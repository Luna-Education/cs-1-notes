// Loads activities from activities/**/*.yaml and checks answers.
//
// A YAML file holds the activities for one page: activities/memory/pointers.yaml
// goes with docs/memory/pointers.md. Each top-level key is an activity id, and
// the page embeds it as <div data-activity="memory/pointers/<id>"></div>.
//
// Answers never leave the server: publicView() is what the browser gets, and
// check() grades a response against the full definition.
import { readdir, readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parse } from 'yaml';
import { runCode } from './codapi.ts';
import { HttpError } from './http.ts';

const ACTIVITIES_DIR = fileURLToPath(new URL('../activities/', import.meta.url));
const ID_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)+$/i;
const SANDBOXES: Record<string, string> = { c: 'gcc', cpp: 'cpp' };


export interface CheckResult {
  correct: boolean;
  explanation?: string;
  [detail: string]: unknown;
}

// Participation activities count once they're answered correctly, with any
// number of tries. Challenge activities count only if the first answer is
// correct. Set with `kind: challenge` in the YAML.
export const KINDS = ['participation', 'challenge'] as const;
export type Kind = (typeof KINDS)[number];

// What each activity type builds from its YAML.
interface Checker {
  publicView(): object;
  check(response: unknown): CheckResult | Promise<CheckResult>;
}

export interface Activity extends Checker {
  kind: Kind;
}

// What the browser sent. Every field is untrusted, so each checker reads the
// fields it needs and validates them.
type Response = Record<string, unknown>;

function asResponse(value: unknown): Response {
  return value && typeof value === 'object' ? (value as Response) : {};
}

// Shared fields of every activity in the YAML.
interface BaseDef {
  type: string;
  kind?: string;
  prompt?: string;
  explain?: string;
}

// ---------- Loading ----------

interface CachedFile {
  mtimeMs: number;
  activities: Map<string, Activity>;
}

const files = new Map<string, CachedFile>();

// Files are re-read when they change, so edits show up without a restart.
async function loadFile(file: string): Promise<Map<string, Activity> | null> {
  const filePath = path.join(ACTIVITIES_DIR, file + '.yaml');
  const info = await stat(filePath).catch(() => null);
  if (!info) return null;
  const cached = files.get(filePath);
  if (cached && cached.mtimeMs === info.mtimeMs) return cached.activities;

  const doc = (parse(await readFile(filePath, 'utf8')) || {}) as Record<string, unknown>;
  const activities = new Map<string, Activity>();
  for (const [id, def] of Object.entries(doc)) {
    try {
      activities.set(id, prepare(def));
    } catch (err) {
      throw new HttpError(`${file}.yaml, activity "${id}": ${(err as Error).message}`, 500);
    }
  }
  files.set(filePath, { mtimeMs: info.mtimeMs, activities });
  return activities;
}

// Every page that has activities, e.g. "memory/pointers".
export async function activityPages(): Promise<string[]> {
  const files = await readdir(ACTIVITIES_DIR, { recursive: true }).catch(() => []);
  return files
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => f.slice(0, -'.yaml'.length).split(path.sep).join('/'))
    .sort();
}

// Every activity on a page, with its full id, e.g. for working out a score.
export async function pageActivities(page: string): Promise<{ id: string; kind: Kind }[]> {
  const activities = await loadFile(page);
  if (!activities) return [];
  return [...activities].map(([id, activity]) => ({ id: `${page}/${id}`, kind: activity.kind }));
}

export async function getActivity(fullId: unknown): Promise<Activity> {
  if (typeof fullId !== 'string' || !ID_PATTERN.test(fullId)) {
    throw new HttpError('Invalid activity id');
  }
  const slash = fullId.lastIndexOf('/');
  const activities = await loadFile(fullId.slice(0, slash));
  const activity = activities?.get(fullId.slice(slash + 1));
  if (!activity) throw new HttpError(`No activity "${fullId}"`, 404);
  return activity;
}

function prepare(def: unknown): Activity {
  if (!def || typeof def !== 'object') throw new Error('expected a mapping');
  const { type } = def as BaseDef;
  if (!Object.hasOwn(TYPES, type)) {
    throw new Error(`unknown type "${type}" (use ${Object.keys(TYPES).join(', ')})`);
  }
  const kind = (def as BaseDef).kind ?? 'participation';
  if (!(KINDS as readonly string[]).includes(kind)) throw new Error(`kind must be ${KINDS.join(' or ')}`);
  const checker = TYPES[type as keyof typeof TYPES](def as never);
  return {
    kind: kind as Kind,
    publicView: () => ({ ...checker.publicView(), kind }),
    check: (response) => checker.check(response),
  };
}

// ---------- Helpers ----------

function shuffle<T>(items: T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function lines(text: unknown): string[] {
  return String(text).replace(/\n+$/, '').split('\n');
}

function sandboxFor(lang: unknown): string {
  const sandbox = typeof lang === 'string' ? SANDBOXES[lang] : undefined;
  if (!sandbox) throw new Error(`lang must be one of ${Object.keys(SANDBOXES).join(', ')}`);
  return sandbox;
}

// ---------- Multiple choice ----------
//
// choices: list of { text, correct?, feedback? }. More than one correct
// choice (or multiple: true) makes it select-all-that-apply.

interface Choice {
  text: string;
  correct?: boolean;
  feedback?: string;
}

interface MultipleChoiceDef extends BaseDef {
  choices?: (string | Choice)[];
  multiple?: boolean;
}

function multipleChoice(def: MultipleChoiceDef): Checker {
  const choices: Choice[] = (def.choices || []).map((c) => (typeof c === 'string' ? { text: c } : c));
  const correct = choices.flatMap((c, i) => (c.correct ? [i] : []));
  if (choices.length < 2) throw new Error('needs at least two choices');
  if (!correct.length) throw new Error('no choice is marked correct: true');
  const multiple = Boolean(def.multiple) || correct.length > 1;

  return {
    publicView: () => ({
      type: 'multiple-choice',
      prompt: def.prompt,
      multiple,
      choices: choices.map((c) => c.text),
    }),
    check(response) {
      const raw = asResponse(response).selected;
      const selected = [...new Set(Array.isArray(raw) ? raw : [])].filter(
        (i): i is number => Number.isInteger(i) && i >= 0 && i < choices.length,
      );
      if (!selected.length) throw new HttpError('Select an answer first');
      if (!multiple && selected.length > 1) throw new HttpError('Select only one answer');
      const isCorrect = selected.length === correct.length && selected.every((i) => correct.includes(i));
      const feedback = selected
        .filter((i) => choices[i].feedback && !choices[i].correct)
        .map((i) => choices[i].feedback);
      return {
        correct: isCorrect,
        feedback: isCorrect ? [] : feedback,
        explanation: isCorrect ? def.explain : undefined,
      };
    },
  };
}

// ---------- Fill in the blank ----------
//
// Blanks are written [[answer]] in either `code` (with `lang`) or `text`
// (markdown). Separate accepted answers with |, and write a literal pipe as \|.
// Matching ignores spacing around symbols, so "& x" matches "&x".

interface FillInTheBlankDef extends BaseDef {
  code?: string;
  text?: string;
  lang?: string;
  case_sensitive?: boolean;
}

type Segment = string | { blank: number; size: number };

const BLANK = /\[\[((?:[^\]\\]|\\.)+?)\]\]/g;

function normalize(answer: unknown, caseSensitive: boolean): string {
  const s = String(answer).trim().replace(/\s+/g, ' ').replace(/\s*([^\w\s])\s*/g, '$1');
  return caseSensitive ? s : s.toLowerCase();
}

function fillInTheBlank(def: FillInTheBlankDef): Checker {
  const source = def.code ?? def.text;
  if (typeof source !== 'string') throw new Error('needs `code` or `text`');
  if (def.code !== undefined) sandboxFor(def.lang);
  const caseSensitive = def.case_sensitive ?? true;

  const segments: Segment[] = [];
  const answers: string[][] = [];
  let last = 0;
  for (const match of source.matchAll(BLANK)) {
    segments.push(source.slice(last, match.index));
    const accepted = match[1].split(/(?<!\\)\|/).map((a) => a.replace(/\\(.)/g, '$1'));
    const size = Math.max(4, ...accepted.map((a) => a.length + 1));
    segments.push({ blank: answers.length, size });
    answers.push(accepted.map((a) => normalize(a, caseSensitive)));
    last = match.index + match[0].length;
  }
  segments.push(source.slice(last).replace(/\n+$/, ''));
  if (!answers.length) throw new Error('has no [[blanks]]');

  return {
    publicView: () => ({
      type: 'fill-in-the-blank',
      prompt: def.prompt,
      format: def.code !== undefined ? 'code' : 'text',
      lang: def.lang,
      segments,
    }),
    check(response) {
      const raw = asResponse(response).answers;
      const given = Array.isArray(raw) ? raw : [];
      const blanks = answers.map((accepted, i) => accepted.includes(normalize(given[i] ?? '', caseSensitive)));
      const isCorrect = blanks.every(Boolean);
      return { correct: isCorrect, blanks, explanation: isCorrect ? def.explain : undefined };
    },
  };
}

// ---------- Parsons problem ----------
//
// `solution` is the blocks in order: a string (one block per line) or a list
// (each item a block, which may span lines). `distractors` are extra blocks
// that don't belong. Indentation is shown as written.

interface ParsonsDef extends BaseDef {
  lang?: string;
  solution?: string | string[];
  distractors?: string | string[];
}

function toBlocks(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value.map((b) => String(b).replace(/\n+$/, ''));
  return lines(value).filter((line) => line.trim() !== '');
}

// Indexes of the longest increasing run (not necessarily contiguous) in `seq`.
function longestIncreasing(seq: number[]): Set<number> {
  const best = seq.map(() => 1);
  const prev = seq.map(() => -1);
  for (let i = 0; i < seq.length; i++) {
    for (let j = 0; j < i; j++) {
      if (seq[j] < seq[i] && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1;
        prev[i] = j;
      }
    }
  }
  const keep = new Set<number>();
  let i = best.indexOf(Math.max(0, ...best));
  while (i >= 0) {
    keep.add(i);
    i = prev[i];
  }
  return keep;
}

function parsons(def: ParsonsDef): Checker {
  const solution = toBlocks(def.solution);
  const distractors = toBlocks(def.distractors);
  if (solution.length < 2) throw new Error('solution needs at least two blocks');
  const all = solution.concat(distractors);

  return {
    publicView() {
      let blocks: string[];
      do blocks = shuffle(all);
      while (blocks.every((b, i) => b === all[i]));
      return { type: 'parsons', prompt: def.prompt, lang: def.lang, blocks };
    },
    check(response) {
      const raw = asResponse(response).order;
      const order = Array.isArray(raw) ? raw.map(String) : [];
      if (!order.length) throw new HttpError('Move some blocks into your solution first');
      const isCorrect = order.length === solution.length && order.every((b, i) => b === solution[i]);
      if (isCorrect) return { correct: true, explanation: def.explain };

      // Match each block to its place in the solution (identical blocks, like
      // two "}" lines, are interchangeable), then flag the fewest blocks that
      // would need to move.
      const used = solution.map(() => false);
      const places = order.map((block) => {
        const i = solution.findIndex((s, k) => !used[k] && s === block);
        if (i >= 0) used[i] = true;
        return i;
      });
      const placed = places.flatMap((p, i) => (p >= 0 ? [i] : []));
      const inOrder = longestIncreasing(placed.map((i) => places[i]));
      const keep = new Set([...inOrder].map((k) => placed[k]));
      const misplaced = order.flatMap((_, i) => (keep.has(i) ? [] : [i]));
      const missing = used.filter((u) => !u).length;

      const message = misplaced.length
        ? 'The highlighted blocks are out of place or don’t belong.'
        : `Your solution is missing ${missing === 1 ? 'a block' : missing + ' blocks'}.`;
      return { correct: false, misplaced, message };
    },
  };
}

// ---------- Coding exercise ----------
//
// `code` is the starting program. Lines between "@edit" and "@end" are
// editable and everything else is locked. Each test runs the program and
// compares its output. A test with its own `program` runs that instead, with
// each "@student" line replaced by the student's next editable region, so
// hidden tests can call the student's code with different values.

interface TestDef {
  name?: string;
  hidden?: boolean;
  program?: string;
  output?: string;
}

interface CodeDef extends BaseDef {
  lang?: string;
  code?: string;
  tests?: TestDef[];
}

interface Part {
  editable: boolean;
  text: string;
}

const MAX_REGION = 20000;

function parseTemplate(code: string): Part[] {
  const parts: { editable: boolean; lines: string[] }[] = [];
  let current: (typeof parts)[number] | null = null;
  for (const line of lines(code)) {
    const marker = line.trim();
    if (marker === '@edit' || marker === '@end') {
      const editable = marker === '@edit';
      if (current && current.editable === editable) {
        throw new Error(`"${marker}" without a matching "${editable ? '@end' : '@edit'}"`);
      }
      current = { editable, lines: [] };
      parts.push(current);
      continue;
    }
    if (!current) {
      current = { editable: false, lines: [] };
      parts.push(current);
    }
    current.lines.push(line);
  }
  if (current?.editable) throw new Error('"@edit" without a matching "@end"');
  return parts
    .filter((p) => p.editable || p.lines.length)
    .map((p) => ({ editable: p.editable, text: p.lines.join('\n') }));
}

function fillStudentCode(program: string, regions: string[]): string {
  let next = 0;
  return lines(program)
    .map((line) => {
      const match = line.trim().match(/^@student(?:\s+(\d+))?$/);
      if (!match) return line;
      const index = match[1] ? Number(match[1]) - 1 : next;
      next = index + 1;
      if (regions[index] === undefined) throw new Error(`no editable region ${index + 1}`);
      return regions[index];
    })
    .join('\n');
}

function normalizeOutput(text: unknown): string {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n+$/, '');
}

function codeExercise(def: CodeDef): Checker {
  const sandbox = sandboxFor(def.lang);
  const parts = parseTemplate(def.code || '');
  const regionCount = parts.filter((p) => p.editable).length;
  if (!regionCount) throw new Error('code has no "@edit" ... "@end" region');
  const tests = (def.tests || []).map((t, i) => ({
    name: t.name || `Test ${i + 1}`,
    hidden: Boolean(t.hidden),
    program: t.program,
    output: normalizeOutput(t.output),
  }));
  if (!tests.length) throw new Error('needs at least one test');
  for (const t of tests) if (t.program) fillStudentCode(t.program, Array(regionCount).fill(''));

  return {
    publicView: () => ({
      type: 'code',
      prompt: def.prompt,
      lang: def.lang,
      sandbox,
      parts,
      tests: tests.filter((t) => !t.hidden).map((t) => ({ name: t.name, output: t.output })),
      hiddenTests: tests.filter((t) => t.hidden).length,
    }),
    async check(response) {
      const regions = asResponse(response).regions;
      if (
        !Array.isArray(regions) ||
        regions.length !== regionCount ||
        regions.some((r) => typeof r !== 'string' || r.length > MAX_REGION)
      ) {
        throw new HttpError('Invalid code submission');
      }
      const student = (regions as string[]).map((r) => r.replace(/\n+$/, ''));
      let next = 0;
      const program = parts.map((p) => (p.editable ? student[next++] : p.text)).join('\n');

      const results: object[] = [];
      for (const test of tests) {
        const code = test.program ? fillStudentCode(test.program, student) : program;
        const run = await runCode(sandbox, code);
        const actual = normalizeOutput(run.stdout);
        const passed = run.ok && actual === test.output;
        results.push(
          test.hidden
            ? { name: test.name, hidden: true, passed }
            : { name: test.name, passed, expected: test.output, actual, stderr: run.ok ? '' : run.stderr },
        );
        // A program that doesn't compile fails every test the same way. Only
        // stop on a visible test: gcc quotes source lines, which would show
        // a hidden test's code.
        if (!test.hidden && !run.ok && /error:/.test(run.stderr)) {
          return { correct: false, error: run.stderr, tests: results };
        }
      }
      const isCorrect = results.every((r) => (r as { passed: boolean }).passed);
      return { correct: isCorrect, tests: results, explanation: isCorrect ? def.explain : undefined };
    },
  };
}

const TYPES = {
  'multiple-choice': multipleChoice,
  'fill-in-the-blank': fillInTheBlank,
  parsons,
  code: codeExercise,
};
