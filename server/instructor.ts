// /instructor/grades: what the server knows about the course you last opened
// from Canvas, and whether each score reached the gradebook. Only for
// instructors of that course.
import type http from 'node:http';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from './db/index.ts';
import { activityLinks, courses, enrollments, scoreSyncs, users } from './db/schema.ts';
import { HttpError, escapeHtml } from './http.ts';
import { getSession } from './session.ts';

function cell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '<td class="muted">—</td>';
  if (value instanceof Date) return `<td>${escapeHtml(value.toLocaleString('en-US', { timeZone: 'UTC' }))} UTC</td>`;
  return `<td>${escapeHtml(String(value))}</td>`;
}

function table(headers: string[], rows: unknown[][]): string {
  if (!rows.length) return '<p class="muted">None.</p>';
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')}</tbody></table>`;
}

export async function gradesStatus(db: Database | null, req: http.IncomingMessage, res: http.ServerResponse) {
  const session = await getSession(db, req);
  if (!db || !session?.courseId) {
    throw new HttpError('Open the notes from your Canvas course as an instructor first, then reload this page.', 401);
  }
  const courseId = session.courseId;
  const [me] = await db
    .select({ role: enrollments.role })
    .from(enrollments)
    .where(and(eq(enrollments.userId, session.userId), eq(enrollments.courseId, courseId)));
  if (me?.role !== 'instructor') throw new HttpError('Only instructors of this course can see this page.', 403);

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  const links = await db.select().from(activityLinks).where(eq(activityLinks.courseId, courseId)).orderBy(activityLinks.id);

  // Everyone the server has seen launch from this course, with their saved work.
  const people = await db
    .select({
      name: users.name,
      email: users.email,
      role: enrollments.role,
      lastSeenAt: users.lastSeenAt,
      attempts: sql<number>`(select count(*)::int from attempts a where a.user_id = ${users.id})`,
      completed: sql<number>`(select count(*)::int from activity_progress p where p.user_id = ${users.id} and p.completed_at is not null)`,
    })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(eq(enrollments.courseId, courseId))
    .orderBy(enrollments.role, users.name);

  const syncs = await db
    .select({
      name: users.name,
      link: activityLinks.title,
      page: activityLinks.page,
      kind: activityLinks.kind,
      sentScore: scoreSyncs.sentScore,
      sentAt: scoreSyncs.sentAt,
      pending: sql<boolean>`${scoreSyncs.pendingVersion} > ${scoreSyncs.sentVersion}`,
      failures: scoreSyncs.failures,
      retryAt: sql<string | null>`case when ${scoreSyncs.retryAt} = 'infinity' then 'after the next change' else ${scoreSyncs.retryAt}::text end`,
      lastError: scoreSyncs.lastError,
    })
    .from(scoreSyncs)
    .innerJoin(users, eq(users.id, scoreSyncs.userId))
    .innerJoin(activityLinks, eq(activityLinks.id, scoreSyncs.activityLinkId))
    .where(eq(activityLinks.courseId, courseId))
    .orderBy(desc(scoreSyncs.sentAt));

  const body = `
<h1>Grades: ${escapeHtml(course?.title || 'this course')}</h1>
<p class="muted">Only people who have opened the notes from Canvas appear here. Opening an
assignment as an instructor resends its scores for every student who has started the page.</p>

<h2>Assignments</h2>
<p class="muted">Scores can only be sent for assignments with a gradebook column, which
Canvas provides when the assignment is graded.</p>
${table(
  ['Title', 'Page', 'Kind', 'Gradebook column'],
  links.map((l) => [l.title, l.page, l.kind, l.lineItemUrl ? 'yes' : 'no: not graded, or not opened since it was']),
)}

<h2>People</h2>
<p class="muted">Role as Canvas reported it on the person's last launch. Only students get
scores; Canvas's Test Student never does.</p>
${table(
  ['Name', 'Email', 'Role', 'Attempts', 'Activities completed', 'Last launch'],
  people.map((p) => [p.name, p.email, p.role, p.attempts, p.completed, p.lastSeenAt]),
)}

<h2>Scores sent to Canvas</h2>
${table(
  ['Student', 'Assignment', 'Page', 'Kind', 'Last score sent', 'Sent at', 'Waiting to send', 'Failures', 'Next try', 'Last error'],
  syncs.map((s) => [
    s.name, s.link, s.page, s.kind,
    s.sentScore === null ? null : `${Math.round(s.sentScore * 1000) / 10}%`,
    s.sentAt, s.pending ? 'yes' : 'no', s.failures || null, s.retryAt, s.lastError,
  ]),
)}`;

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>Grades status</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:2em;color:#24292f}
table{border-collapse:collapse;margin:.5em 0 1.5em;font-size:14px}
th,td{border:1px solid #d0d7de;padding:.35em .6em;text-align:left;vertical-align:top;max-width:32em;overflow-wrap:anywhere}
th{background:#f6f8fa}.muted{color:#57606a}
</style></head><body>${body}</body></html>`);
}
