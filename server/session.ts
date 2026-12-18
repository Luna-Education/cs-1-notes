// Login sessions: a random token in an HttpOnly cookie, stored hashed.
import { createHash, randomBytes } from 'node:crypto';
import type http from 'node:http';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { Database } from './db/index.ts';
import { sessions, users } from './db/schema.ts';
import { getCookie, setCookie } from './http.ts';

const COOKIE = 'cs1_session';
const LIFETIME_DAYS = 7; // after this, open the notes from Canvas again

export interface Session {
  userId: number;
  name: string | null;
  courseId: number | null;
}

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function startSession(
  db: Database,
  res: http.ServerResponse,
  values: { userId: number; courseId: number | null; activityLinkId: number | null },
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LIFETIME_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({ id: hash(token), expiresAt, ...values });
  // Expired sessions are only ever looked up and ignored, so clear them out
  // now and then.
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  setCookie(res, COOKIE, token, { maxAge: LIFETIME_DAYS * 24 * 60 * 60 });
}

export async function getSession(db: Database | null, req: http.IncomingMessage): Promise<Session | null> {
  const token = getCookie(req, COOKIE);
  if (!db || !token) return null;
  const [row] = await db
    .select({ userId: sessions.userId, courseId: sessions.courseId, name: users.name })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hash(token)), gt(sessions.expiresAt, new Date())));
  return row ?? null;
}
