import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { UploadStatus, YoutubePrivacy } from "$shared/types";
import { accountKey } from "./auth";
import { config } from "./config";
import { db } from "./db";

/**
 * Upload finished clips to the signed-in user's own YouTube channel.
 * Uploads need user OAuth (an API key or service account cannot own a channel), so each
 * account connects once with the youtube.upload scope; the refresh token lives in SQLite
 * and access tokens are refreshed here. Google keeps uploads from an unaudited API project
 * private, and in consent-screen Testing mode the refresh token dies after 7 days.
 */

const { auth } = config;
const SCOPE = "https://www.googleapis.com/auth/youtube.upload";
const STATE_COOKIE = "yt_state";
const redirectUri = `${auth.publicUrl}/api/youtube/callback`;
const secure = auth.publicUrl.startsWith("https://");
export const RECONNECT = "YouTube access expired or was revoked. Connect YouTube again.";

export const youtubeUploadEnabled =
  config.youtube.upload && auth.clientId !== "" && auth.clientSecret !== "" && auth.publicUrl !== "";

const q = {
  get: db.query<{ token: string }, { email: string }>("SELECT refresh_token AS token FROM youtube_tokens WHERE email = $email"),
  put: db.query(
    `INSERT INTO youtube_tokens (email, refresh_token, updated_at) VALUES ($email, $token, $now)
     ON CONFLICT (email) DO UPDATE SET refresh_token = excluded.refresh_token, updated_at = excluded.updated_at`
  ),
  delete: db.query("DELETE FROM youtube_tokens WHERE email = $email"),
};

export const isConnected = (account: string) => q.get.get({ email: account }) !== null;

// ── Tokens ───────────────────────────────────────────────────────────────────

const accessTokens = new Map<string, { token: string; expiresAt: number }>();

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: auth.clientId, client_secret: auth.clientSecret, ...params }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
    error?: string;
  };
  return { ok: res.ok, status: res.status, body };
}

async function accessToken(account: string): Promise<string> {
  const cached = accessTokens.get(account);
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;
  const row = q.get.get({ email: account });
  if (!row) throw new Error(RECONNECT);

  const { ok, status, body } = await tokenRequest({ grant_type: "refresh_token", refresh_token: row.token });
  if (body.error === "invalid_grant") {
    // Revoked, or the 7 day limit of a consent screen in Testing mode: the token is dead for good.
    q.delete.run({ email: account });
    accessTokens.delete(account);
    throw new Error(RECONNECT);
  }
  if (!ok || !body.access_token) throw new Error(`Google token refresh failed (HTTP ${status})`);
  accessTokens.set(account, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

// ── Connect / disconnect (OAuth code flow, like sign-in in auth.ts) ─────────

const UUID = /^[0-9a-f-]{36}$/;

/** After the round trip to Google, App.svelte reopens this clip from `?clip=`. */
const back = (result: string, clip?: string) => `/?youtube=${result}${clip && UUID.test(clip) ? `&clip=${clip}` : ""}`;

export const youtubeOauth = new Hono()
  .get("/connect", (c) => {
    if (!youtubeUploadEnabled) return c.json({ error: "YouTube upload not configured" }, 503);
    const state = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const clip = c.req.query("clip") ?? "";
    setCookie(c, STATE_COOKIE, `${state}.${UUID.test(clip) ? clip : ""}`, {
      httpOnly: true,
      secure,
      sameSite: "Lax",
      path: "/api/youtube",
      maxAge: 600,
    });
    const account = accountKey(c);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: auth.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPE,
      access_type: "offline",
      prompt: "consent", // always hand out a refresh token, also on reconnect
      state,
      ...(account !== "local" && { login_hint: account }),
    }).toString();
    return c.redirect(url.toString());
  })
  .get("/callback", async (c) => {
    const [expected, clip] = (getCookie(c, STATE_COOKIE) ?? "").split(".");
    deleteCookie(c, STATE_COOKIE, { path: "/api/youtube", secure });
    const { code, state, error } = c.req.query();
    if (!youtubeUploadEnabled) return c.redirect(back("failed"));
    if (error) return c.redirect(back("cancelled", clip));
    if (!code || !state || state !== expected) return c.redirect(back("failed", clip));

    const res = await tokenRequest({ code, redirect_uri: redirectUri, grant_type: "authorization_code" }).catch(() => null);
    if (!res?.ok || !res.body.access_token) return c.redirect(back("failed", clip));
    // Granular consent: the user can untick the scope and still "allow".
    if (!res.body.scope?.split(" ").includes(SCOPE)) return c.redirect(back("denied", clip));
    if (!res.body.refresh_token) return c.redirect(back("failed", clip));

    const account = accountKey(c);
    q.put.run({ email: account, token: res.body.refresh_token, now: Date.now() });
    accessTokens.set(account, {
      token: res.body.access_token,
      expiresAt: Date.now() + (res.body.expires_in ?? 3600) * 1000,
    });
    return c.redirect(back("connected", clip));
  })
  .post("/disconnect", async (c) => {
    const account = accountKey(c);
    const row = q.get.get({ email: account });
    q.delete.run({ email: account });
    accessTokens.delete(account);
    // Best effort: the local token is gone either way.
    if (row) {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        body: new URLSearchParams({ token: row.token }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }
    return c.json({ connected: false });
  });

// ── Upload ───────────────────────────────────────────────────────────────────

export interface UploadMeta {
  title: string;
  description: string;
  tags: string[];
  privacy: YoutubePrivacy;
}

const uploads = new Map<string, UploadStatus>();
// One upload at a time: the home uplink is the bottleneck, parallel uploads only slow each other.
let queue: Promise<unknown> = Promise.resolve();

const uploadKey = (account: string, jobId: string) => `${account}:${jobId}`;

/** In memory: a restart drops it, and the client reports the upload as interrupted. */
export const uploadStatus = (account: string, jobId: string) => uploads.get(uploadKey(account, jobId)) ?? null;

/** Starts once per clip and account; repeated calls return the running or finished upload. */
export function startUpload(account: string, jobId: string, filePath: string, meta: UploadMeta): UploadStatus {
  const key = uploadKey(account, jobId);
  const existing = uploads.get(key);
  if (existing && existing.status !== "error") return existing;

  const status: UploadStatus = { status: "pending", progress: "Waiting for another upload" };
  uploads.set(key, status);
  queue = queue
    .then(() =>
      uploadVideo(filePath, meta, () => accessToken(account), (progress) => uploads.set(key, { status: "pending", progress }))
    )
    .then((videoId) => {
      uploads.set(key, { status: "done", videoId });
      console.log(`[youtube] ${jobId} uploaded as ${videoId}`);
    })
    .catch((err) => {
      const error = err instanceof Error ? err.message : "Upload failed";
      uploads.set(key, { status: "error", error });
      console.error(`[youtube] ${jobId} failed: ${error}`);
    })
    .finally(() => setTimeout(() => uploads.delete(key), config.clipTtlMs));
  return status;
}

const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KiB
const MAX_RETRIES = 5;

/** Resumable upload in chunks: progress per chunk, and a dropped connection resumes instead of restarting. */
export async function uploadVideo(
  filePath: string,
  meta: UploadMeta,
  token: () => Promise<string>,
  progress: (msg: string) => void
): Promise<string> {
  const file = Bun.file(filePath);
  if (!(await file.exists())) throw new Error("Clip file expired on the server. Create the clip again.");
  const size = file.size;

  progress("Starting upload");
  const init = await fetch(UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: "22" },
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!init.ok) throw new Error(await apiError(init));
  const session = init.headers.get("location");
  if (!session) throw new Error("YouTube did not return an upload session");

  let offset = 0;
  let failures = 0;
  let probe = false; // after a failure, ask YouTube how much arrived before sending more
  while (true) {
    progress(`Uploading to YouTube ${Math.floor((offset / size) * 100)}%`);
    const end = Math.min(offset + CHUNK, size);
    const res = await fetch(session, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${await token()}`,
        "Content-Range": probe ? `bytes */${size}` : `bytes ${offset}-${end - 1}/${size}`,
      },
      body: probe ? undefined : file.slice(offset, end),
      signal: AbortSignal.timeout(probe ? 30_000 : 180_000),
    }).catch(() => null);

    if (res?.ok) {
      const video = (await res.json()) as { id?: string };
      if (!video.id) throw new Error("YouTube accepted the upload but returned no video id");
      return video.id;
    }
    if (res?.status === 308) {
      // "Range: bytes=0-N" = received through N; no header = nothing yet.
      const range = res.headers.get("range")?.match(/-(\d+)$/);
      offset = range ? Number(range[1]) + 1 : 0;
      probe = false;
      failures = 0;
      continue;
    }
    if (res && ![500, 502, 503, 504].includes(res.status)) throw new Error(await apiError(res));
    if (++failures > MAX_RETRIES) throw new Error("Upload kept failing. Check the server's internet connection and try again.");
    await Bun.sleep(1000 * 2 ** failures);
    probe = true;
  }
}

/** Google API error → message that names the cause and the next step. */
async function apiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; errors?: { reason?: string }[] };
  } | null;
  const reason = body?.error?.errors?.[0]?.reason;
  if (res.status === 401) return RECONNECT;
  if (reason === "quotaExceeded" || reason === "rateLimitExceeded")
    return "YouTube API daily quota used up (about 6 uploads a day). Try again tomorrow or upload in YouTube Studio.";
  if (reason === "uploadLimitExceeded") return "This channel hit YouTube's upload limit. Try again later.";
  if (reason === "youtubeSignupRequired") return "This Google account has no YouTube channel yet. Create one, then try again.";
  return `YouTube API error (HTTP ${res.status})${body?.error?.message ? `: ${body.error.message}` : ""}`;
}
