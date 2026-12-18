// Serves the notes (docs/) and the activity API from one origin.
//
//   GET  /api/health                    health check for Coolify
//   GET  /api/activity?id=<page>/<id>   the question, without its answer
//   POST /api/check  { id, response }   grades a response
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { getActivity, ActivityError } from './activities.ts';
import { db, migrateDatabase, closeDatabase } from './db/index.ts';

const PORT = Number(process.env.PORT) || 3000;
const DOCS_DIR = fileURLToPath(new URL('../docs/', import.meta.url));
const MAX_BODY = 64 * 1024;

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

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ActivityError('Request too large', 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body === 'object' ? body : {};
  } catch {
    throw new ActivityError('Invalid JSON');
  }
}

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

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  if (req.method === 'GET' && url.pathname === '/api/health') return health(res);
  if (req.method === 'GET' && url.pathname === '/api/activity') {
    const activity = await getActivity(url.searchParams.get('id'));
    return sendJson(res, 200, activity.publicView());
  }
  if (req.method === 'POST' && url.pathname === '/api/check') {
    const { id, response } = await readJson(req);
    const activity = await getActivity(id);
    // Attempts are saved with recordAttempt() once students sign in through
    // Canvas (LTI); until then there's no one to save them for.
    return sendJson(res, 200, await activity.check(response));
  }
  sendJson(res, 404, { error: 'Not found' });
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
    else await serveStatic(res, url);
  } catch (err) {
    const status = err instanceof ActivityError ? err.status : 500;
    if (status >= 500) console.error(err);
    if (!res.headersSent) sendJson(res, status, { error: (err as Error).message });
    else res.end();
  }
});

await migrateDatabase();
server.listen(PORT, () => {
  console.log(`Notes and activity API on http://localhost:${PORT}`);
  if (!db) console.log('No DB_URL set: answers are checked but not saved.');
});

// Finish open requests and close the database pool on Ctrl+C or a redeploy.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void closeDatabase().then(() => process.exit(0)));
    server.closeAllConnections();
  });
}
