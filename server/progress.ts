// Saves attempts, keeps each student's per-activity progress up to date, and
// summarizes it for the account page.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { activityPages, pageActivities } from './activities.ts';
import type { Database } from './db/index.ts';
import { activityProgress, attempts } from './db/schema.ts';

export async function recordAttempt(
  db: Database,
  userId: number,
  activityId: string,
  response: unknown,
  correct: boolean,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(attempts).values({ userId, activityId, response, correct });
    await tx
      .insert(activityProgress)
      .values({
        userId,
        activityId,
        attempts: 1,
        firstTryCorrect: correct,
        completedAt: correct ? sql`now()` : null,
      })
      .onConflictDoUpdate({
        target: [activityProgress.userId, activityProgress.activityId],
        set: {
          attempts: sql`${activityProgress.attempts} + 1`,
          // The first correct answer completes it, and later ones don't move
          // that time. firstTryCorrect never changes after the first attempt.
          ...(correct && { completedAt: sql`coalesce(${activityProgress.completedAt}, now())` }),
          updatedAt: sql`now()`,
        },
      });
  });
}

// ---------- The account page's progress report ----------

const DOCS_DIR = fileURLToPath(new URL('../docs/', import.meta.url));

interface PageInfo {
  title: string;
  order: number;
}

// Page titles and order come from the sidebar, so the account page lists
// pages the way the notes do. Pages missing from it (like the test page) use
// their first heading and go last.
async function pageInfo(pages: string[]): Promise<Map<string, PageInfo>> {
  const info = new Map<string, PageInfo>();
  const sidebar = await readFile(path.join(DOCS_DIR, '_sidebar.md'), 'utf8').catch(() => '');
  let order = 0;
  for (const [, title, href] of sidebar.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const page = href.replace(/^\.?\//, '').replace(/\.md$/, '');
    if (!info.has(page)) info.set(page, { title, order: order++ });
  }
  for (const page of pages) {
    if (info.has(page)) continue;
    const markdown = await readFile(path.join(DOCS_DIR, page + '.md'), 'utf8').catch(() => '');
    const heading = markdown.match(/^#\s+(.+)$/m);
    info.set(page, { title: heading ? heading[1].trim() : page, order: Number.MAX_SAFE_INTEGER });
  }
  return info;
}

export interface PageProgress {
  page: string;
  title: string;
  participation: { done: number; total: number };
  challenge: { done: number; attempted: number; total: number };
}

// For each page with activities: participation activities answered correctly,
// and challenge activities answered correctly on the first try.
export async function progressReport(db: Database, userId: number): Promise<PageProgress[]> {
  const pages = await activityPages();
  const info = await pageInfo(pages);
  const rows = await db
    .select({
      activityId: activityProgress.activityId,
      completedAt: activityProgress.completedAt,
      firstTryCorrect: activityProgress.firstTryCorrect,
    })
    .from(activityProgress)
    .where(eq(activityProgress.userId, userId));
  const byId = new Map(rows.map((r) => [r.activityId, r]));

  const report: PageProgress[] = [];
  for (const page of pages) {
    const activities = await pageActivities(page);
    const participation = activities.filter((a) => a.kind === 'participation');
    const challenge = activities.filter((a) => a.kind === 'challenge');
    report.push({
      page,
      title: info.get(page)!.title,
      participation: {
        done: participation.filter((a) => byId.get(a.id)?.completedAt).length,
        total: participation.length,
      },
      challenge: {
        done: challenge.filter((a) => byId.get(a.id)?.firstTryCorrect).length,
        attempted: challenge.filter((a) => byId.has(a.id)).length,
        total: challenge.length,
      },
    });
  }
  return report.sort((a, b) => info.get(a.page)!.order - info.get(b.page)!.order || a.page.localeCompare(b.page));
}
