/**
 * Verify Firebase Auth ID tokens inside a Cloudflare Worker (no Admin SDK needed).
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
 */

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache: { keys: Map<string, CryptoKey>; expiresAt: number } | null = null;

export interface VerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export class AuthError extends Error {
  status = 401;
}

export function base64UrlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = (input + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(part: string): any {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
}

async function getSigningKeys(): Promise<Map<string, CryptoKey>> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new AuthError('Could not load Firebase signing keys');
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
  const { keys } = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
  const map = new Map<string, CryptoKey>();
  for (const jwk of keys) {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    map.set(jwk.kid, key);
  }
  jwksCache = { keys: map, expiresAt: Date.now() + maxAge * 1000 };
  return map;
}

/** Validate the token's claims (exported for unit tests). */
export function checkClaims(payload: any, projectId: string, nowSec = Math.floor(Date.now() / 1000)): void {
  if (payload.aud !== projectId) throw new AuthError('Token audience mismatch');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('Token issuer mismatch');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) throw new AuthError('Token expired');
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) throw new AuthError('Token issued in the future');
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) throw new AuthError('Invalid auth_time');
  if (!payload.sub || typeof payload.sub !== 'string') throw new AuthError('Token has no subject');
}

export async function verifyIdToken(token: string, projectId: string): Promise<VerifiedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AuthError('Malformed token');
  const [h, p, sig] = parts;
  const header = decodeJson(h);
  const payload = decodeJson(p);
  if (header.alg !== 'RS256' || !header.kid) throw new AuthError('Unsupported token');

  checkClaims(payload, projectId);

  const keys = await getSigningKeys();
  let key = keys.get(header.kid);
  if (!key) {
    jwksCache = null; // keys may have rotated
    key = (await getSigningKeys()).get(header.kid);
  }
  if (!key) throw new AuthError('Unknown signing key');

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlDecode(sig),
    new TextEncoder().encode(`${h}.${p}`)
  );
  if (!valid) throw new AuthError('Invalid token signature');

  return { uid: payload.sub, email: payload.email ?? null, emailVerified: !!payload.email_verified };
}

export async function requireUser(request: Request, projectId: string): Promise<VerifiedUser> {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new AuthError('Sign in required');
  return verifyIdToken(match[1], projectId);
}
