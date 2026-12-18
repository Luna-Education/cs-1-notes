// Prints a new private key for the tool as one LTI_PRIVATE_KEY=... line, with
// newlines written as \n so it fits in .env or Coolify's environment page.
// Canvas reads the matching public key from /lti/jwks.json.
//
//   npm run lti:keygen
import { generateKeyPairSync } from 'node:crypto';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
console.log('LTI_PRIVATE_KEY=' + privateKey.trim().replace(/\n/g, '\\n'));
