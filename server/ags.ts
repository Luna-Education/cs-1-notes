// Canvas's grade service (LTI Assignment and Grade Services).
//
// To send a score, the tool signs a short JWT with its private key and trades
// it at Canvas's token endpoint for an access token (OAuth 2 client
// credentials). With that token it reads the assignment's line item (its
// gradebook column) for the points possible, then posts the score.
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import type { LtiConfig } from './config.ts';
import { toolKey } from './tool-key.ts';

// A failed request to Canvas. `permanent` means Canvas refused it in a way
// that retrying won't change, such as a user who isn't a student there.
export class GradeServiceError extends Error {
  permanent: boolean;
  constructor(message: string, status: number) {
    super(message);
    this.permanent = status >= 400 && status < 500 && ![401, 408, 429].includes(status);
  }
}

const SCOPES = [
  'https://purl.imsglobal.org/spec/lti-ags/scope/score',
  'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem.readonly',
];
const TIMEOUT_MS = 15000;
const LINE_ITEM_CACHE_MS = 5 * 60 * 1000; // points possible rarely change

let token: { value: string; expiresAt: number } | null = null;
const lineItems = new Map<string, { scoreMaximum: number; fetchedAt: number }>();

async function accessToken(lti: LtiConfig): Promise<string> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const key = await toolKey();
  if (!key) throw new Error('LTI_PRIVATE_KEY isn’t set, so scores can’t be sent to Canvas.');

  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer(lti.clientId)
    .setSubject(lti.clientId)
    .setAudience(lti.tokenUrl)
    .setIssuedAt()
    .setExpirationTime('5m')
    .setJti(randomUUID())
    .sign(key.privateKey);

  const res = await fetch(lti.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope: SCOPES.join(' '),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Canvas refused an access token (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return token.value;
}

// A request with the access token. A 401 means the token was revoked or
// expired early, so get a new one and try once more.
async function gradeServiceFetch(lti: LtiConfig, url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${await accessToken(lti)}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 && attempt === 0) {
      token = null;
      continue;
    }
    if (!res.ok) {
      throw new GradeServiceError(`Canvas returned HTTP ${res.status} for ${url}: ${(await res.text()).slice(0, 300)}`, res.status);
    }
    return res;
  }
}

async function scoreMaximum(lti: LtiConfig, lineItemUrl: string): Promise<number> {
  const cached = lineItems.get(lineItemUrl);
  if (cached && Date.now() - cached.fetchedAt < LINE_ITEM_CACHE_MS) return cached.scoreMaximum;
  const res = await gradeServiceFetch(lti, lineItemUrl, {
    headers: { Accept: 'application/vnd.ims.lis.v2.lineitem+json' },
  });
  const { scoreMaximum } = (await res.json()) as { scoreMaximum?: number };
  if (typeof scoreMaximum !== 'number' || scoreMaximum <= 0) {
    throw new Error(`The Canvas assignment has no points possible (${lineItemUrl}).`);
  }
  lineItems.set(lineItemUrl, { scoreMaximum, fetchedAt: Date.now() });
  return scoreMaximum;
}

// Sends `fraction` (0..1) of the assignment's points for one student, who is
// identified by their Canvas user id (the launch's `sub`).
export async function sendScore(lti: LtiConfig, lineItemUrl: string, canvasUserId: string, fraction: number) {
  const max = await scoreMaximum(lti, lineItemUrl);
  const url = new URL(lineItemUrl);
  url.pathname = url.pathname.replace(/\/$/, '') + '/scores';
  await gradeServiceFetch(lti, url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.ims.lis.v1.score+json' },
    body: JSON.stringify({
      userId: canvasUserId,
      scoreGiven: Math.round(fraction * max * 100) / 100,
      scoreMaximum: max,
      activityProgress: fraction >= 1 ? 'Completed' : 'InProgress',
      gradingProgress: 'FullyGraded',
      timestamp: new Date().toISOString(),
    }),
  });
  return max;
}
