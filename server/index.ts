// Serves the notes (docs/), the activity API and Canvas sign-in from one origin.
//
//   GET  /api/health                    health check for Coolify
//   GET  /api/activity?id=<page>/<id>   the question, without its answer
//   POST /api/check  { id, response }   grades a response (and saves it when signed in)
//   GET  /api/me?page=<page>            who's signed in, and what they've finished on a page
//   GET  /api/progress                  the signed-in student's progress on every page
//   *    /lti/login, POST /lti/launch   Canvas sign-in (see lti.ts)
//   GET  /lti/jwks.json, /lti/config.json   the tool's public key and Canvas configuration
//   GET  /instructor/grades             what was saved and sent to Canvas (instructors only)
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { getActivity } from './activities.ts';
import { LTI, PORT, PUBLIC_URL } from './config.ts';
import { db, migrateDatabase, closeDatabase } from './db/index.ts';
import { activityProgress, enrollments } from './db/schema.ts';
import { HttpError, readForm, readJson, sendErrorPage, sendJson } from './http.ts';
import { ltiLaunch, ltiLogin, toolConfiguration, toolJwks } from './lti.ts';
import { markForAttempt, startScoreSender } from './grades.ts';
import { gradesStatus } from './instructor.ts';
import { progressReport, recordAttempt } from './progress.ts';
import { getSession } from './session.ts';

const DOCS_DIR = fileURLToPath(new URL('../docs/', import.meta.url));
const PAGE_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// For Coolify's health check: 200 when the server can answer requests and
// reach the database (if one is configured), 503 otherwise.
async function health(res: http.ServerResponse): Promise<void> {
  if (!db) return sendJson(res, 200, { ok: true, database: 'not configured' });
  try {
    await db.execute(sql`select 1`);
    sendJson(res, 200, { ok: true, database: 'ok' });
  } catch (err) {
    sendJson(res, 503, { ok: false, database: (err as Error).message });
  }
}

// Who's signed in, and which activities on `page` they've already finished.
async function me(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const session = await getSession(db, req);
  if (!session || !db) return sendJson(res, 200, { user: null, completed: [] });
  const [enrollment] = session.courseId
    ? await db
        .select({ role: enrollments.role })
        .from(enrollments)
        .where(and(eq(enrollments.userId, session.userId), eq(enrollments.courseId, session.courseId)))
    : [];
  const page = url.searchParams.get('page') || '';
  let completed: string[] = [];
  if (PAGE_PATTERN.test(page)) {
    const rows = await db
      .select({ activityId: activityProgress.activityId })
      .from(activityProgress)
      .where(
        and(
          eq(activityProgress.userId, session.userId),
          isNotNull(activityProgress.completedAt),
          sql`starts_with(${activityProgress.activityId}, ${page + '/'})`,
        ),
      );
    completed = rows.map((r) => r.activityId);
  }
  sendJson(res, 200, { user: { name: session.name, role: enrollment?.role ?? null }, completed });
}

// The account page: who's signed in, and their progress on every page.
async function progress(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const session = await getSession(db, req);
  if (!session || !db) return sendJson(res, 200, { user: null, pages: [] });
  const [enrollment] = session.courseId
    ? await db
        .select({ role: enrollments.role })
        .from(enrollments)
        .where(and(eq(enrollments.userId, session.userId), eq(enrollments.courseId, session.courseId)))
    : [];
  sendJson(res, 200, {
    user: { name: session.name, role: enrollment?.role ?? null },
    pages: await progressReport(db, session.userId),
  });
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  if (req.method === 'GET' && url.pathname === '/api/health') return health(res);
  if (req.method === 'GET' && url.pathname === '/api/me') return me(req, res, url);
  if (req.method === 'GET' && url.pathname === '/api/progress') return progress(req, res);
  if (req.method === 'GET' && url.pathname === '/api/activity') {
    const activity = await getActivity(url.searchParams.get('id'));
    return sendJson(res, 200, activity.publicView());
  }
  if (req.method === 'POST' && url.pathname === '/api/check') {
    const { id, response } = await readJson(req);
    const activity = await getActivity(id);
    const result = await activity.check(response);
    const session = await getSession(db, req);
    if (session && db) {
      await recordAttempt(db, session.userId, id as string, response, result.correct);
      await markForAttempt(db, session.userId, id as string);
    }
    return sendJson(res, 200, { ...result, saved: Boolean(session) });
  }
  sendJson(res, 404, { error: 'Not found' });
}

async function handleLti(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  if (url.pathname === '/lti/login' && (req.method === 'GET' || req.method === 'POST')) {
    // Canvas may start the login either way.
    const params = req.method === 'POST' ? await readForm(req) : url.searchParams;
    return ltiLogin(db, params, res);
  }
  if (url.pathname === '/lti/launch' && req.method === 'POST') return ltiLaunch(db, req, res);
  if (url.pathname === '/lti/jwks.json' && req.method === 'GET') return sendJson(res, 200, await toolJwks());
  if (url.pathname === '/lti/config.json' && req.method === 'GET') return sendJson(res, 200, toolConfiguration());
  throw new HttpError('Not found', 404);
}

async function serveStatic(res: http.ServerResponse, url: URL): Promise<void> {
  let filePath = path.join(DOCS_DIR, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(DOCS_DIR)) {
    res.writeHead(403).end();
    return;
  }
  let info = await stat(filePath).catch(() => null);
  if (info?.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    info = await stat(filePath).catch(() => null);
  }
  if (!info?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(filePath)] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
  });
  createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else if (url.pathname.startsWith('/lti/')) await handleLti(req, res, url);
    else if (url.pathname === '/instructor/grades' && req.method === 'GET') await gradesStatus(db, req, res);
    else await serveStatic(res, url);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error(err);
    const message = err instanceof HttpError ? err.message : 'Something went wrong on the server.';
    if (res.headersSent) res.end();
    // People see these errors in a browser (or the Canvas frame), so they get a page.
    else if (url.pathname.startsWith('/lti/')) sendErrorPage(res, status, 'Couldn’t open the notes', message);
    else if (url.pathname.startsWith('/instructor/')) sendErrorPage(res, status, 'Grades status', message);
    else sendJson(res, status, { error: message });
  }
});

await migrateDatabase();
server.listen(PORT, () => {
  console.log(`Notes and activity API on http://localhost:${PORT} (public URL ${PUBLIC_URL})`);
  if (!db) console.log('No DB_URL set: answers are checked but not saved.');
  if (!LTI) console.log('No CANVAS_URL / LTI_CLIENT_ID set: Canvas sign-in is off.');
  startScoreSender();
});

// Finish open requests and close the database pool on Ctrl+C or a redeploy.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void closeDatabase().then(() => process.exit(0)));
    server.closeAllConnections();
  });
}
