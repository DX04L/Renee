// Verifies a Firebase ID token issued by LF's Firebase project (Google sign-in in LinFamily).
// Rule source: Core AI 06-auth.md, 「獨立子站／跨網域 App 的登入信任」: verify signature, issuer,
// audience, expiry and freshness on our own server; LF roles are not passed on.
export const LF_PROJECT = "linfamily-31cb6";
export const LF_ORIGIN = "https://linfamily.pages.dev";
const JWKS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const MAX_AGE_S = 300; // LF fetches a fresh token right before posting it

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const decode = (part) => JSON.parse(new TextDecoder().decode(b64url(part)));

let cache = { at: 0, keys: null };

export async function verifyLfToken(token, { fetcher = fetch, now = Date.now(), project = LF_PROJECT } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const [h, p, s] = parts;
  const header = decode(h);
  const claims = decode(p);
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad header");
  if (!cache.keys || now - cache.at > 3600_000 || !cache.keys.some((k) => k.kid === header.kid)) {
    const res = await fetcher(JWKS);
    if (!res.ok) throw new Error("keys unavailable");
    cache = { at: now, keys: (await res.json()).keys || [] };
  }
  const jwk = cache.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("bad signature");
  const t = Math.floor(now / 1000);
  if (claims.iss !== `https://securetoken.google.com/${project}` || claims.aud !== project) throw new Error("wrong project");
  if (!(claims.exp > t) || !(claims.iat <= t + 60) || t - claims.iat > MAX_AGE_S) throw new Error("expired or stale");
  if (!claims.sub || !claims.email || claims.email_verified !== true) throw new Error("no verified email");
  return { email: claims.email.toLowerCase(), name: claims.name || null, exp: claims.exp * 1000 };
}

export function resetKeyCache() { cache = { at: 0, keys: null }; }
