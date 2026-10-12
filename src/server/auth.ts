import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { SessionUser } from "$shared/types";
import { config } from "./config";
import { db } from "./db";

const { auth } = config;
const SESSION_COOKIE = "sid";
const STATE_COOKIE = "oauth_state";
const redirectUri = `${auth.publicUrl}/api/auth/callback`;
// Tunnel traffic reaches us as plain http on loopback, so the public URL decides Secure.
const secure = auth.publicUrl.startsWith("https://");

/** Fail closed: a misconfigured server must not come up open on a public tunnel. */
export function assertAuthConfig() {
  if (auth.off) {
    console.warn("[auth] AUTH=off: sign-in disabled, app open to anyone who can reach it");
    return;
  }
  const missing = [
    !auth.clientId && "GOOGLE_CLIENT_ID",
    !auth.clientSecret && "GOOGLE_CLIENT_SECRET",
    !auth.publicUrl && "PUBLIC_URL",
    auth.allowedEmails.size === 0 && "ALLOWED_EMAILS",
  ].filter(Boolean);
  if (missing.length) throw new Error(`[auth] missing ${missing.join(", ")} (or set AUTH=off for local dev)`);
  if (auth.allowedEmails.has("*"))
    console.warn("[auth] ALLOWED_EMAILS=*: access = Google Console test users. Publishing the consent screen opens the app to every Google account");
}

const q = {
  insert: db.query(
    "INSERT INTO sessions (token_hash, email, name, picture, expires_at) VALUES ($hash, $email, $name, $picture, $expires)"
  ),
  get: db.query<SessionUser, { hash: string; now: number }>(
    "SELECT email, name, picture FROM sessions WHERE token_hash = $hash AND expires_at > $now"
  ),
  delete: db.query("DELETE FROM sessions WHERE token_hash = $hash"),
  prune: db.query("DELETE FROM sessions WHERE expires_at <= $now"),
};

export function pruneSessions() {
  q.prune.run({ now: Date.now() });
}

const randomToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const hashToken = (token: string) => new Bun.CryptoHasher("sha256").update(token).digest("hex");

// "*" = trust Google's own gate: consent screen in Testing mode only lets its test users sign in.
export const isAllowed = (email: string) => auth.allowedEmails.has("*") || auth.allowedEmails.has(email.toLowerCase());

function sessionUser(c: Context): SessionUser | null {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const user = q.get.get({ hash: hashToken(token), now: Date.now() });
  // Re-check the allowlist each request so removing an email revokes access on restart.
  return user && isAllowed(user.email) ? user : null;
}

/** Who owns per-account data. Only call behind requireAuth; "local" when sign-in is off. */
export function accountKey(c: Context): string {
  return auth.off ? "local" : sessionUser(c)!.email;
}

/** Guards /api/* and /clips/*. */
export async function requireAuth(c: Context, next: Next) {
  if (auth.off || sessionUser(c)) return next();
  return c.json({ error: "Sign in required" }, 401);
}

interface IdTokenClaims {
  iss: string;
  aud: string;
  exp: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

/**
 * Claims from an ID token received straight from Google's token endpoint over TLS
 * (OIDC Core 3.1.3.7 allows skipping the signature check in that case). Still check iss/aud/exp.
 */
export function parseIdToken(idToken: string, now = Date.now()): IdTokenClaims | null {
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString()) as IdTokenClaims;
    const issOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
    return issOk && claims.aud === auth.clientId && claims.exp * 1000 > now ? claims : null;
  } catch {
    return null;
  }
}

async function exchangeCode(code: string): Promise<IdTokenClaims | null> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: auth.clientId,
      client_secret: auth.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const { id_token } = (await res.json()) as { id_token?: string };
  return id_token ? parseIdToken(id_token) : null;
}

export const authApi = new Hono()
  .get("/me", (c) => {
    if (auth.off) return c.json({ user: null });
    const user = sessionUser(c);
    return user ? c.json({ user }) : c.json({ error: "Sign in required" }, 401);
  })
  .get("/login", (c) => {
    if (auth.off) return c.redirect("/");
    const state = randomToken();
    setCookie(c, STATE_COOKIE, state, { httpOnly: true, secure, sameSite: "Lax", path: "/api/auth", maxAge: 600 });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: auth.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    }).toString();
    return c.redirect(url.toString());
  })
  .get("/callback", async (c) => {
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/api/auth", secure });
    const { code, state, error } = c.req.query();
    if (error) return c.redirect("/?auth=cancelled");
    if (!code || !state || state !== expected) return c.redirect("/?auth=failed");

    const claims = await exchangeCode(code).catch(() => null);
    if (!claims?.email || claims.email_verified !== true) return c.redirect("/?auth=failed");
    if (!isAllowed(claims.email)) return c.redirect("/?auth=denied");

    const token = randomToken();
    q.insert.run({
      hash: hashToken(token),
      email: claims.email.toLowerCase(),
      name: claims.name ?? claims.email,
      picture: claims.picture ?? null,
      expires: Date.now() + auth.sessionTtlMs,
    });
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: auth.sessionTtlMs / 1000,
    });
    return c.redirect("/");
  })
  // Plain form POST; SameSite=Lax keeps cross-site forms from carrying the cookie.
  .post("/logout", (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) q.delete.run({ hash: hashToken(token) });
    deleteCookie(c, SESSION_COOKIE, { path: "/", secure });
    return c.redirect("/", 303);
  });
