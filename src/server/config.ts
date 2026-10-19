import { resolve, join } from "node:path";

const env = process.env;
const dataDir = resolve(env.DATA_DIR ?? "./data");

export const config = {
  port: Number(env.PORT ?? 3000),
  // Bind to loopback: cloudflared connects locally, nothing else should.
  hostname: env.HOST ?? "127.0.0.1",
  dbPath: join(dataDir, "clipper.db"),
  clipsDir: join(dataDir, "clips"),
  subsDir: join(dataDir, "subs"),
  workDir: join(dataDir, "work"),
  webDir: resolve(env.WEB_DIR ?? "./dist/web"),
  // i3-2120 class CPU: one ffmpeg at a time is fastest overall.
  concurrency: Number(env.CONCURRENCY ?? 1),
  maxQueue: Number(env.MAX_QUEUE ?? 20),
  ffmpegPreset: env.FFMPEG_PRESET ?? "veryfast",
  // Netscape cookies.txt for yt-dlp, set in Settings (or placed by hand), used when the file exists.
  // YouTube answers a flagged IP with 429 + "Sign in to confirm you're not a bot"; cookies of a
  // signed-in (throwaway) account get past it. yt-dlp rewrites the file, so it lives in the data
  // dir (writable under the systemd sandbox, chmod 700).
  ytdlpCookies: resolve(env.YTDLP_COOKIES ?? join(dataDir, "youtube-cookies.txt")),
  clipTtlMs: 60 * 60 * 1000,
  // Shorts auto-framing (optional): needs a Python with opencv-python-headless. Off when it can't import cv2.
  autoFrame: {
    python: env.FACE_PYTHON ?? "python3",
    script: resolve("./scripts/face_detect.py"),
    model: resolve("./models/face_detection_yunet_2023mar.onnx"),
  },
  subsTtlMs: 6 * 60 * 60 * 1000,
  // AI moment analysis via OpenAI-compatible chat APIs, tried in order (primary → fallback).
  // A provider that is not configured is skipped; AI is off when none are.
  ai: {
    maxConcurrent: 2,
    cacheTtlMs: Number(env.AI_CACHE_DAYS ?? 30) * 24 * 60 * 60 * 1000,
    providers: [
      {
        // Self-hosted Hermes (OpenAI-compatible chat endpoint, e.g. on the same VPS). Tried first when
        // set; a local server may need no key, so it is enabled by its URL, not by the key.
        name: "hermes",
        baseUrl: (env.HERMES_BASE_URL ?? "").replace(/\/$/, ""),
        model: env.HERMES_MODEL ?? "hermes-agent",
        apiKey: env.HERMES_API_KEY ?? "", // secret — .env only
        enabled: Boolean(env.HERMES_BASE_URL),
      },
      {
        name: "sumopod",
        baseUrl: (env.AI_BASE_URL ?? "https://ai.sumopod.com/v1").replace(/\/$/, ""),
        model: env.AI_MODEL ?? "MiniMax-M2.7-highspeed",
        apiKey: env.SUMOPOD_API_KEY ?? "", // secret — .env only
        enabled: Boolean(env.SUMOPOD_API_KEY),
      },
      {
        // Workers AI: 10k neurons/day free.
        name: "cloudflare",
        baseUrl: `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID ?? ""}/ai/v1`,
        model: env.CF_AI_MODEL ?? "@cf/zai-org/glm-4.7-flash",
        apiKey: env.CF_AI_TOKEN ?? "", // secret — .env only
        enabled: Boolean(env.CF_ACCOUNT_ID && env.CF_AI_TOKEN),
      },
    ].filter((p) => p.enabled),
  },
  // Trending on the home page via YouTube Data API v3 (optional; off when key unset).
  // YouTube retired its Trending page, so yt-dlp can't scrape it anymore.
  youtube: {
    apiKey: env.YOUTUBE_API_KEY ?? "", // secret — .env only
    region: env.TRENDING_REGION ?? "ID",
    language: env.TRENDING_LANGUAGE ?? "id", // podcast search relevance language
    // Upload finished clips to the user's own channel (OAuth, youtube.upload scope). Opt-in: needs
    // the scope on the consent screen and PUBLIC_URL/api/youtube/callback as a redirect URI.
    upload: env.YOUTUBE_UPLOAD === "on",
  },
  // Google sign-in gates the whole app (fail closed: server refuses to start without it unless AUTH=off).
  auth: {
    off: env.AUTH === "off",
    clientId: env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: env.GOOGLE_CLIENT_SECRET ?? "", // secret — .env only
    // Public origin the browser sees (tunnel hostname, or http://localhost:5173 in dev). Builds the OAuth redirect URI.
    publicUrl: (env.PUBLIC_URL ?? "").replace(/\/$/, ""),
    allowedEmails: new Set(
      (env.ALLOWED_EMAILS ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),
    sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  },
  // Web Push (optional). Secrets — set in .env only; push is disabled when unset.
  vapid: {
    publicKey: env.VAPID_PUBLIC_KEY ?? "",
    privateKey: env.VAPID_PRIVATE_KEY ?? "",
    subject: env.VAPID_SUBJECT ?? "mailto:admin@localhost",
  },
};
