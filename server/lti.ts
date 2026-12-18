// Canvas sign-in through LTI 1.3.
//
// A launch from Canvas takes two requests:
//   1. Canvas posts to /lti/login. We save a one-time `state` and `nonce`,
//      put the state in a cookie, and send the browser to Canvas's authorize
//      endpoint.
//   2. Canvas posts a signed id_token back to /lti/launch. We check the state
//      against the cookie, the token's signature against Canvas's public
//      keys, and the nonce against the saved one. Then we save the user,
//      course and assignment, start a session, and open the page.
//
// Each Canvas assignment points at /lti/launch?page=<page>&kind=<kind>, so
// one assignment covers one page's activities of one kind. Canvas passes that
// URL along as the token's target_link_uri.
import { randomBytes } from 'node:crypto';
import type http from 'node:http';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWK, type JWTPayload } from 'jose';
import { KINDS, type Kind } from './activities.ts';
import { LTI, PUBLIC_URL, type LtiConfig } from './config.ts';
import type { Database } from './db/index.ts';
import { activityLinks, courses, enrollments, ltiStates, users } from './db/schema.ts';
import { markForLink } from './grades.ts';
import { HttpError, getCookie, readForm, redirect, setCookie } from './http.ts';
import { startSession } from './session.ts';
import { toolKey } from './tool-key.ts';

const STATE_COOKIE = 'lti_state';
const STATE_MINUTES = 10;
const PAGE_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i;

const CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/';
const AGS_CLAIM = 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint';
const AGS_SCOPES = [
  'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
  'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem.readonly',
  'https://purl.imsglobal.org/spec/lti-ags/scope/result.readonly',
  'https://purl.imsglobal.org/spec/lti-ags/scope/score',
];

function requireLti(): LtiConfig {
  if (!LTI) throw new HttpError('Canvas sign-in isn’t set up on this server (CANVAS_URL and LTI_CLIENT_ID).', 503);
  return LTI;
}

function requireDb(db: Database | null): Database {
  if (!db) throw new HttpError('Canvas sign-in needs a database (DB_URL).', 503);
  return db;
}

function isOurUrl(url: string | null | undefined): boolean {
  return Boolean(url) && (url === PUBLIC_URL || url!.startsWith(PUBLIC_URL + '/') || url!.startsWith(PUBLIC_URL + '?'));
}

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60 * 1000);
}

// ---------- 1. Login ----------

export async function ltiLogin(dbOrNull: Database | null, params: URLSearchParams, res: http.ServerResponse) {
  const lti = requireLti();
  const db = requireDb(dbOrNull);
  const iss = params.get('iss');
  const loginHint = params.get('login_hint');
  const target = params.get('target_link_uri');
  if (!iss || !loginHint || !target) {
    throw new HttpError('This address is for signing in from Canvas. Open the notes from your Canvas course instead.');
  }
  if (iss !== lti.issuer) {
    throw new HttpError(`Canvas identified itself as "${iss}", but this server expects "${lti.issuer}". Set LTI_ISSUER to "${iss}".`);
  }
  const clientId = params.get('client_id');
  if (clientId && clientId !== lti.clientId) {
    throw new HttpError(`This launch is for client id ${clientId}, but LTI_CLIENT_ID is ${lti.clientId}.`);
  }
  if (!isOurUrl(target)) throw new HttpError(`The launch URL ${target} isn't on ${PUBLIC_URL}. Check PUBLIC_URL.`);

  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  await db.insert(ltiStates).values({ state, nonce });
  await db.delete(ltiStates).where(lt(ltiStates.createdAt, minutesAgo(STATE_MINUTES)));
  setCookie(res, STATE_COOKIE, state, { maxAge: STATE_MINUTES * 60, path: '/lti' });

  const url = new URL(lti.authorizeUrl);
  url.search = new URLSearchParams({
    scope: 'openid',
    response_type: 'id_token',
    response_mode: 'form_post',
    prompt: 'none',
    client_id: lti.clientId,
    // One fixed redirect URI to register in Canvas; the page to open comes
    // from the token's target_link_uri instead.
    redirect_uri: `${PUBLIC_URL}/lti/launch`,
    login_hint: loginHint,
    state,
    nonce,
    ...(params.get('lti_message_hint') && { lti_message_hint: params.get('lti_message_hint')! }),
  }).toString();
  redirect(res, url.toString());
}

// ---------- 2. Launch ----------

let canvasKeys: ReturnType<typeof createRemoteJWKSet> | null = null;

// Fetched once and cached; jose refetches when Canvas rotates to a new key.
function getCanvasKeys(lti: LtiConfig) {
  canvasKeys ??= createRemoteJWKSet(new URL(lti.jwksUrl));
  return canvasKeys;
}

interface LaunchClaims {
  sub: string;
  name: string | null;
  email: string | null;
  role: 'learner' | 'instructor' | 'test_student';
  context: { id: string; title: string | null } | null;
  resourceLink: { id: string; title: string | null } | null;
  page: string | null;
  kind: Kind;
  lineItemUrl: string | null;
}

function claim<T>(payload: JWTPayload, name: string): T | undefined {
  return payload[CLAIM + name] as T | undefined;
}

// The person's role in this course. Course membership roles come first: an
// account admin enrolled as a student is a student here, even though Canvas
// also sends their account-level Administrator role. Canvas marks Student
// View's "Test Student" with a TestUser role (alongside Learner).
const MEMBERSHIP = 'http://purl.imsglobal.org/vocab/lis/v2/membership#';
function courseRole(roles: string[]): LaunchClaims['role'] {
  const member = (names: string[]) => roles.some((r) => names.some((n) => r === MEMBERSHIP + n));
  if (member(['Instructor', 'TeachingAssistant', 'ContentDeveloper', 'Administrator'])) return 'instructor';
  if (roles.some((r) => r.endsWith('#TestUser'))) return 'test_student';
  if (member(['Learner'])) return 'learner';
  // No course enrollment, e.g. an account admin opening the course.
  if (roles.some((r) => r.endsWith('#Administrator'))) return 'instructor';
  return 'learner';
}

function readClaims(lti: LtiConfig, payload: JWTPayload): LaunchClaims {
  if (claim(payload, 'version') !== '1.3.0') throw new HttpError('Unsupported LTI version.');
  const messageType = claim<string>(payload, 'message_type');
  if (messageType !== 'LtiResourceLinkRequest') throw new HttpError(`Unsupported launch type "${messageType}".`);

  const deploymentId = claim<string>(payload, 'deployment_id');
  if (lti.deploymentIds.length && !lti.deploymentIds.includes(deploymentId || '')) {
    throw new HttpError(`Deployment ${deploymentId} isn't in LTI_DEPLOYMENT_IDS.`);
  }
  if (!payload.sub) throw new HttpError('Canvas didn’t say who you are. Make sure the tool’s privacy level is "public".');

  const target = claim<string>(payload, 'target_link_uri');
  if (!isOurUrl(target)) throw new HttpError(`The launch URL ${target} isn't on ${PUBLIC_URL}.`);

  // page and kind come from the assignment's URL, or from custom fields.
  const custom = claim<Record<string, string>>(payload, 'custom') || {};
  const query = new URL(target!).searchParams;
  const page = custom.page || query.get('page');
  const kind = custom.kind || query.get('kind') || 'participation';
  if (page && !PAGE_PATTERN.test(page)) throw new HttpError(`"${page}" isn't a page of the notes.`);
  if (!(KINDS as readonly string[]).includes(kind)) throw new HttpError(`kind must be ${KINDS.join(' or ')}.`);

  const context = claim<{ id: string; title?: string }>(payload, 'context');
  const link = claim<{ id: string; title?: string }>(payload, 'resource_link');
  const ags = payload[AGS_CLAIM] as { lineitem?: string } | undefined;
  return {
    sub: payload.sub,
    name: (payload.name as string) || null,
    email: (payload.email as string) || null,
    role: courseRole(claim<string[]>(payload, 'roles') || []),
    context: context?.id ? { id: context.id, title: context.title || null } : null,
    resourceLink: link?.id ? { id: link.id, title: link.title || null } : null,
    page,
    kind: kind as LaunchClaims['kind'],
    lineItemUrl: ags?.lineitem || null,
  };
}

async function verifyToken(lti: LtiConfig, idToken: string, nonce: string): Promise<JWTPayload> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, getCanvasKeys(lti), {
      issuer: lti.issuer,
      audience: lti.clientId,
      algorithms: ['RS256'],
    }));
  } catch (err) {
    // Name the usual setup mistake outright.
    const iss = (() => {
      try {
        return decodeJwt(idToken).iss;
      } catch {
        return undefined;
      }
    })();
    if (iss && iss !== lti.issuer) {
      throw new HttpError(`Canvas identified itself as "${iss}", but this server expects "${lti.issuer}". Set LTI_ISSUER to "${iss}".`);
    }
    throw new HttpError(`Canvas’s sign-in token isn’t valid: ${(err as Error).message}`);
  }
  if (payload.nonce !== nonce) throw new HttpError('Canvas’s sign-in token doesn’t match this sign-in.');
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== lti.clientId) {
    throw new HttpError('Canvas’s sign-in token is for a different tool.');
  }
  return payload;
}

export async function ltiLaunch(dbOrNull: Database | null, req: http.IncomingMessage, res: http.ServerResponse) {
  const lti = requireLti();
  const db = requireDb(dbOrNull);
  const form = await readForm(req);
  if (form.get('error')) {
    throw new HttpError(`Canvas declined the sign-in: ${form.get('error_description') || form.get('error')}`);
  }
  const idToken = form.get('id_token');
  const state = form.get('state');
  if (!idToken || !state) throw new HttpError('This address is for signing in from Canvas.');

  // The state must come back to the same browser that started the login.
  if (getCookie(req, STATE_COOKIE) !== state) {
    throw new HttpError(
      'This sign-in couldn’t be matched to your browser. Open the notes from Canvas again. If this keeps happening, your browser may be blocking cookies for this site.',
    );
  }
  setCookie(res, STATE_COOKIE, '', { maxAge: 0, path: '/lti' });
  const [saved] = await db
    .delete(ltiStates)
    .where(and(eq(ltiStates.state, state), gt(ltiStates.createdAt, minutesAgo(STATE_MINUTES))))
    .returning();
  if (!saved) throw new HttpError('This sign-in expired or was already used. Open the notes from Canvas again.');

  const claims = readClaims(lti, await verifyToken(lti, idToken, saved.nonce));
  const ids = await saveLaunch(db, lti, claims);
  await startSession(db, res, ids);
  // Send this assignment's scores: the student's own, or everyone's when an
  // instructor opens it. Canvas refuses scores for the Test Student.
  if (ids.activityLinkId && claims.role !== 'test_student') {
    await markForLink(db, ids.activityLinkId, claims.role === 'instructor' ? undefined : ids.userId);
  }
  redirect(res, `/#/${claims.page || ''}`, 303);
}

// Saves (or updates) who launched, from which course and which assignment.
async function saveLaunch(db: Database, lti: LtiConfig, claims: LaunchClaims) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ ltiIssuer: lti.issuer, ltiSubject: claims.sub, name: claims.name, email: claims.email })
      .onConflictDoUpdate({
        target: [users.ltiIssuer, users.ltiSubject],
        set: { name: claims.name, email: claims.email, lastSeenAt: sql`now()` },
      })
      .returning({ id: users.id });

    let courseId: number | null = null;
    let activityLinkId: number | null = null;
    if (claims.context) {
      const [course] = await tx
        .insert(courses)
        .values({ ltiIssuer: lti.issuer, ltiContextId: claims.context.id, title: claims.context.title })
        .onConflictDoUpdate({ target: [courses.ltiIssuer, courses.ltiContextId], set: { title: claims.context.title } })
        .returning({ id: courses.id });
      courseId = course.id;

      await tx
        .insert(enrollments)
        .values({ userId: user.id, courseId, role: claims.role })
        .onConflictDoUpdate({ target: [enrollments.userId, enrollments.courseId], set: { role: claims.role } });

      // Only assignments that name a page are activity links; a launch from
      // course navigation just opens the notes.
      if (claims.resourceLink && claims.page) {
        const values = {
          page: claims.page,
          kind: claims.kind,
          title: claims.resourceLink.title,
          // Canvas only sends the line item to graded assignments, and
          // sometimes only on some launches, so keep a known one.
          ...(claims.lineItemUrl && { lineItemUrl: claims.lineItemUrl }),
        };
        const [link] = await tx
          .insert(activityLinks)
          .values({ courseId, ltiResourceLinkId: claims.resourceLink.id, ...values })
          .onConflictDoUpdate({ target: [activityLinks.courseId, activityLinks.ltiResourceLinkId], set: values })
          .returning({ id: activityLinks.id });
        activityLinkId = link.id;
      }
    }
    return { userId: user.id, courseId, activityLinkId };
  });
}

// ---------- Tool keys and configuration ----------

// The tool's public key, for Canvas to check what the tool signs (sending
// scores to the gradebook). Empty until LTI_PRIVATE_KEY is set.
export async function toolJwks(): Promise<{ keys: JWK[] }> {
  const key = await toolKey();
  return { keys: key ? [key.publicJwk] : [] };
}

// Paste-able configuration for Canvas's Developer Keys page ("Enter URL"
// with this address, or "Paste JSON").
export function toolConfiguration() {
  return {
    title: 'CS 1 Notes',
    description: 'Interactive notes for CS 1, with activities that report to the gradebook.',
    oidc_initiation_url: `${PUBLIC_URL}/lti/login`,
    target_link_uri: `${PUBLIC_URL}/lti/launch`,
    public_jwk_url: `${PUBLIC_URL}/lti/jwks.json`,
    scopes: AGS_SCOPES,
    extensions: [
      {
        platform: 'canvas.instructure.com',
        domain: new URL(PUBLIC_URL).host,
        tool_id: 'cs1-notes',
        privacy_level: 'public', // name and email, so instructors can tell students apart
        settings: {
          text: 'CS 1 Notes',
          placements: [
            {
              placement: 'course_navigation',
              message_type: 'LtiResourceLinkRequest',
              target_link_uri: `${PUBLIC_URL}/lti/launch`,
              text: 'CS 1 Notes',
              default: 'enabled',
            },
          ],
        },
      },
    ],
    custom_fields: {},
  };
}
