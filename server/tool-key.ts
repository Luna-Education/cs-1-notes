// The tool's own key pair, from LTI_PRIVATE_KEY. Canvas reads the public half
// from /lti/jwks.json and uses it to check what the tool signs.
import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { calculateJwkThumbprint, type JWK } from 'jose';
import { LTI } from './config.ts';

export interface ToolKey {
  privateKey: KeyObject;
  publicJwk: JWK;
  kid: string;
}

let cached: Promise<ToolKey | null> | null = null;

export function toolKey(): Promise<ToolKey | null> {
  cached ??= (async () => {
    if (!LTI?.privateKeyPem) return null;
    const privateKey = createPrivateKey(LTI.privateKeyPem);
    const jwk = createPublicKey(privateKey).export({ format: 'jwk' }) as JWK;
    // The key's thumbprint as its id, so a new key gets a new id.
    const kid = await calculateJwkThumbprint(jwk);
    return { privateKey, kid, publicJwk: { ...jwk, kid, alg: 'RS256', use: 'sig' } };
  })();
  return cached;
}
