// Settings from environment variables. See the Dockerfile for the full list.

const port = Number(process.env.PORT) || 3000;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

// The address students reach the notes at. LTI needs it exactly: Canvas only
// redirects to registered URLs, and behind Coolify's proxy the server can't
// tell its public address from the request.
export const PUBLIC_URL = trimSlash(process.env.PUBLIC_URL || `http://localhost:${port}`);
export const PORT = port;

export interface LtiConfig {
  canvasUrl: string;
  issuer: string;
  clientId: string;
  deploymentIds: string[]; // empty: accept any deployment of this client id
  privateKeyPem: string | null;
  authorizeUrl: string;
  jwksUrl: string;
  tokenUrl: string;
}

function loadLti(): LtiConfig | null {
  const canvasUrl = process.env.CANVAS_URL;
  const clientId = process.env.LTI_CLIENT_ID;
  if (!canvasUrl || !clientId) return null;
  const base = trimSlash(canvasUrl);
  return {
    canvasUrl: base,
    // Canvas puts its configured `lti_iss` in every launch. Self-hosted
    // Canvas keeps Instructure's value unless security.yml changes it.
    issuer: process.env.LTI_ISSUER || 'https://canvas.instructure.com',
    clientId,
    deploymentIds: (process.env.LTI_DEPLOYMENT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
    // Environment variables often can't hold newlines, so accept "\n" too.
    privateKeyPem: process.env.LTI_PRIVATE_KEY ? process.env.LTI_PRIVATE_KEY.replace(/\\n/g, '\n') : null,
    authorizeUrl: `${base}/api/lti/authorize_redirect`,
    jwksUrl: `${base}/api/lti/security/jwks`,
    tokenUrl: `${base}/login/oauth2/token`,
  };
}

export const LTI = loadLti();
