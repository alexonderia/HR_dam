import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";

export class AccessError extends Error {
  constructor(public status: number, message = "Доступ запрещён.") { super(message); }
}
export function keyFromEnv(name: string) {
  const path = process.env[`${name}_FILE`];
  const pem = path ? readFileSync(path, "utf8") : process.env[name]?.replace(/\\n/g, "\n");
  if (!pem) throw new Error(`${name}_FILE is required`);
  return pem;
}
export type Claims = Record<string, unknown> & { iss: string; aud: string; sub: string; iat: number; exp: number };
const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
export function signToken(claims: Claims, key: string, typ: string) {
  const value = `${encoded({ alg: "RS256", typ })}.${encoded(claims)}`;
  return `${value}.${sign("RSA-SHA256", Buffer.from(value), createPrivateKey(key)).toString("base64url")}`;
}
export function verifyToken(token: string, key: string, typ: string, issuer: string, audience: string, now = Date.now()): Claims {
  try {
    if (token.length > 16384) throw new Error();
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p))) throw new Error();
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    if (header.alg !== "RS256" || header.typ !== typ || Object.keys(header).some(k => !["alg", "typ"].includes(k))) throw new Error();
    if (!verify("RSA-SHA256", Buffer.from(parts.slice(0, 2).join(".")), createPublicKey(key), Buffer.from(parts[2], "base64url"))) throw new Error();
    const c = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (c.iss !== issuer || c.aud !== audience || typeof c.sub !== "string" || !c.sub ||
      !Number.isInteger(c.exp) || !Number.isInteger(c.iat) || c.iat > now / 1000 + 5 || c.exp <= now / 1000 || c.exp <= c.iat) throw new Error();
    return c;
  } catch { throw new AccessError(401, "Сессия или токен недействительны."); }
}
export function cookieValue(header: string | undefined, name: string) {
  const values = (header || "").split(";").map(p => p.trim()).filter(p => p.startsWith(`${name}=`));
  if (values.length > 1) throw new AccessError(401);
  return values.length ? values[0].slice(name.length + 1) : undefined;
}
export function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}${secure ? "; Secure" : ""}`;
}
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const localHttp = (url: URL) => url.protocol === "http:" && loopbackHosts.has(url.hostname);
export function cookieSettings() {
  const origin = new URL(process.env.APP_ORIGIN || "http://localhost:3000");
  const local = localHttp(origin);
  if (origin.protocol !== "https:" && !local) throw new Error("APP_ORIGIN must use HTTPS outside localhost");
  return { origin: origin.origin, secure: !local };
}
export function checkOrigin(method: string, origin: string | undefined, allowed: string) {
  if (["GET", "HEAD", "OPTIONS"].includes(method) || origin === allowed) return;
  // Local browser entry points may use either the hostname or a loopback IP.
  // Keep the configured port and restrict this exception to local HTTP only.
  if (origin) {
    try {
      const expected = new URL(allowed), actual = new URL(origin);
      if (localHttp(expected) && localHttp(actual) && expected.port === actual.port && actual.origin === origin) return;
    } catch { /* Invalid origins fail closed below. */ }
  }
  throw new AccessError(403, "Недопустимый источник запроса.");
}
