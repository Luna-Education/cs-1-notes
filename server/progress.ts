// Saves attempts and keeps each student's per-activity progress up to date.
import { sql } from 'drizzle-orm';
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
