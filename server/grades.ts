// Keeps Canvas's gradebook in step with students' progress.
//
// Each Canvas assignment (activity link) covers one page's activities of one
// kind. The score is the fraction of those activities a student has done:
//   participation: answered correctly at some point
//   challenge:     answered correctly on the first try
//
// Anything that can change a score marks the (student, assignment) pair in
// score_syncs; the sender then works out the score and posts it to Canvas,
// retrying with backoff if Canvas is unreachable.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { pageActivities, type Kind } from './activities.ts';
import { GradeServiceError, sendScore } from './ags.ts';
import { LTI } from './config.ts';
import { db, type Database } from './db/index.ts';
import { activityProgress } from './db/schema.ts';

const RETRY_SECONDS = Number(process.env.SCORE_RETRY_SECONDS) || 60; // first retry; doubles up to an hour
const BATCH = 50;

export async function computeScore(database: Database, userId: number, page: string, kind: Kind): Promise<number> {
  const ids = (await pageActivities(page)).filter((a) => a.kind === kind).map((a) => a.id);
  if (!ids.length) throw new Error(`The page "${page}" has no ${kind} activities.`);
  const rows = await database
    .select({ completedAt: activityProgress.completedAt, firstTryCorrect: activityProgress.firstTryCorrect })
    .from(activityProgress)
    .where(and(eq(activityProgress.userId, userId), inArray(activityProgress.activityId, ids)));
  const done = rows.filter((r) => (kind === 'challenge' ? r.firstTryCorrect : r.completedAt !== null)).length;
  return done / ids.length;
}

// ---------- Marking scores to send ----------

// Upserting a row bumps its pendingVersion, so the sender knows to send it.
const UPSERT = sql`
  on conflict (user_id, activity_link_id) do update set
    pending_version = score_syncs.pending_version + 1,
    failures = 0,
    retry_at = null`;

// After a student's attempt: every graded assignment for that page in the
// courses they're a student in.
export async function markForAttempt(database: Database, userId: number, activityId: string): Promise<void> {
  const page = activityId.slice(0, activityId.lastIndexOf('/'));
  await database.execute(sql`
    insert into score_syncs (user_id, activity_link_id)
    select ${userId}, l.id
    from activity_links l
    join enrollments e on e.course_id = l.course_id and e.user_id = ${userId} and e.role = 'learner'
    where l.page = ${page} and l.line_item_url is not null
    ${UPSERT}`);
  sendPendingScores();
}

// After a launch of a graded assignment: resend it for one student (their
// first launch, or work they did before Canvas knew the gradebook column),
// or, when an instructor opens it, for every student who has started the
// page. Opening an assignment as the instructor is how to push scores again
// after changing its points.
export async function markForLink(database: Database, activityLinkId: number, userId?: number): Promise<void> {
  await database.execute(sql`
    insert into score_syncs (user_id, activity_link_id)
    select e.user_id, l.id
    from activity_links l
    join enrollments e on e.course_id = l.course_id and e.role = 'learner'
    where l.id = ${activityLinkId}
      and l.line_item_url is not null
      ${userId === undefined ? sql`` : sql`and e.user_id = ${userId}`}
      and exists (
        select 1 from activity_progress p
        where p.user_id = e.user_id and starts_with(p.activity_id, l.page || '/'))
    ${UPSERT}`);
  sendPendingScores();
}

// ---------- Sending ----------

interface PendingRow extends Record<string, unknown> {
  user_id: number;
  activity_link_id: number;
  pending_version: number;
  failures: number;
  lti_subject: string;
  user_name: string | null;
  link_title: string | null;
  page: string;
  kind: Kind;
  line_item_url: string;
}

let running = false;
let runAgain = false;

// Starts the sender, or asks a running one to look again when it finishes.
export function sendPendingScores(): void {
  if (!db || !LTI) return;
  if (running) {
    runAgain = true;
    return;
  }
  running = true;
  sendBatches(db)
    .catch((err) => console.error('Sending scores to Canvas failed:', err))
    .finally(() => {
      running = false;
      if (runAgain) {
        runAgain = false;
        sendPendingScores();
      }
    });
}

async function sendBatches(database: Database): Promise<void> {
  const lti = LTI!;
  for (;;) {
    const rows = (await database.execute(sql`
      select s.user_id, s.activity_link_id, s.pending_version, s.failures,
             u.lti_subject, u.name as user_name, l.title as link_title, l.page, l.kind, l.line_item_url
      from score_syncs s
      join users u on u.id = s.user_id
      join activity_links l on l.id = s.activity_link_id
      where s.pending_version > s.sent_version
        and (s.retry_at is null or s.retry_at <= now())
        and l.line_item_url is not null
      order by s.retry_at nulls first
      limit ${BATCH}`)) as unknown as PendingRow[];
    if (!rows.length) return;

    for (const row of rows) {
      const where = sql`user_id = ${row.user_id} and activity_link_id = ${row.activity_link_id}`;
      try {
        const score = await computeScore(database, row.user_id, row.page, row.kind);
        const max = await sendScore(lti, row.line_item_url, row.lti_subject, score);
        const points = Math.round(score * max * 100) / 100;
        console.log(`Sent ${row.user_name || 'a student'}’s score for "${row.link_title || row.page}" to Canvas: ${points} / ${max}`);
        await database.execute(sql`
          update score_syncs set
            sent_version = greatest(sent_version, ${row.pending_version}),
            sent_score = ${score}, sent_at = now(),
            failures = 0, retry_at = null, last_error = null
          where ${where}`);
      } catch (err) {
        const failures = row.failures + 1;
        const delay = Math.min(RETRY_SECONDS * 2 ** (failures - 1), 3600);
        const message = (err as Error).message;
        // A refusal waits for the next change (an attempt, or an instructor
        // opening the assignment resets retry_at); anything else backs off.
        const permanent = err instanceof GradeServiceError && err.permanent;
        if (failures === 1) {
          const who = `${row.user_name || 'a student'}’s score for "${row.link_title || row.page}"`;
          const next = permanent ? 'Canvas refused it; not retrying until it changes' : 'will retry';
          console.error(`Couldn’t send ${who} to Canvas (${next}): ${message}`);
        }
        await database.execute(sql`
          update score_syncs set
            failures = ${failures},
            retry_at = ${permanent ? sql`'infinity'::timestamptz` : sql`now() + make_interval(secs => ${delay})`},
            last_error = ${message}
          where ${where} and pending_version = ${row.pending_version}`);
      }
    }
  }
}

// Picks up retries that come due. Called once at startup.
export function startScoreSender(): void {
  if (!db || !LTI) return;
  sendPendingScores();
  setInterval(sendPendingScores, RETRY_SECONDS * 1000).unref();
}
