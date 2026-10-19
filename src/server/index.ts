import { join } from "node:path";
import { Hono, type Context } from "hono";
import { serveStatic } from "hono/bun";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import { zValidator } from "@hono/zod-validator";
import type { z } from "zod";
import type { JobView } from "$shared/types";
import { BUILD_ID } from "$shared/build";
import { config } from "./config";
import { enqueue, finishedClip, getJob, initJobs, isFinal, watchJob } from "./jobs";
import { pushPublicKey } from "./push";
import { aiEnabled, aiMoments, clipMetadata, thumbnailTexts } from "./ai";
import { getTrending, trendingEnabled } from "./trending";
import {
  aiRequest,
  clipJobBody,
  clipRequest,
  customSubtitleConfig,
  framingRequest,
  jobQuery,
  srtQuery,
  subtitleStyleBody,
  clipPreset,
  cookiesBody,
  presetQuery,
  MAX_PRESETS,
  trendingQuery,
  uploadQuery,
  videoQuery,
  youtubeUpload,
} from "./schema";
import { getVideoInfo, readCachedSrt } from "./video-info";
import { clipFrames, clipThumbnail, previewFraming } from "./clip";
import { autoFrameAvailable } from "./autoframe";
import { accountKey, assertAuthConfig, authApi, requireAuth } from "./auth";
import { db } from "./db";
import { cookieStatus, deleteCookies, saveCookies } from "./cookies";
import { isConnected, startUpload, uploadStatus, youtubeOauth, youtubeUploadEnabled } from "./youtube";

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : "Unknown error");

// Report the first validation issue as { error } — same shape as every other API error.
const onInvalid = (result: { success: true } | { success: false; error: z.core.$ZodError }, c: Context) => {
  if (!result.success) return c.json({ error: result.error.issues[0]?.message ?? "Invalid request" }, 400);
};

const settings = {
  get: db.query<{ config: string }, { email: string }>("SELECT custom_subtitle AS config FROM user_settings WHERE email = $email"),
  put: db.query(
    `INSERT INTO user_settings (email, custom_subtitle, updated_at) VALUES ($email, $config, $now)
     ON CONFLICT (email) DO UPDATE SET custom_subtitle = excluded.custom_subtitle, updated_at = excluded.updated_at`
  ),
};

const presets = {
  list: db.query<{ config: string }, { email: string }>("SELECT config FROM clip_presets WHERE email = $email ORDER BY name"),
  count: db.query<{ n: number }, { email: string; name: string }>("SELECT COUNT(*) AS n FROM clip_presets WHERE email = $email AND name != $name"),
  put: db.query(
    `INSERT INTO clip_presets (email, name, config, updated_at) VALUES ($email, $name, $config, $now)
     ON CONFLICT (email, name) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at`
  ),
  delete: db.query("DELETE FROM clip_presets WHERE email = $email AND name = $name"),
};
// Re-validated on read like the subtitle style: rows from an older schema are skipped, not sent to ffmpeg.
const listPresets = (email: string) =>
  presets.list.all({ email }).flatMap((row) => {
    const parsed = clipPreset.safeParse(JSON.parse(row.config));
    return parsed.success ? [parsed.data] : [];
  });

const api = new Hono()
  .get("/video-info", zValidator("query", videoQuery, onInvalid), async (c) => {
    try {
      return c.json(await getVideoInfo(c.req.valid("query").videoId));
    } catch (err) {
      const message = errorMessage(err);
      // Flagged IP: point at the fix instead of only yt-dlp's wording.
      const hint = /not a bot|HTTP Error 429/.test(message) ? " YouTube is blocking this server: add YouTube cookies in Settings." : "";
      return c.json({ error: `Failed to get video info: ${message}${hint}` }, 500);
    }
  })
  // Cached SRT from /video-info; viral analysis runs client-side.
  .get("/viral-moments", zValidator("query", srtQuery, onInvalid), async (c) => {
    const { videoId, lang } = c.req.valid("query");
    const srt = await readCachedSrt(videoId, lang);
    return c.json(
      srt
        ? { srt }
        : {
            srt: null,
            message:
              "No subtitles found for this language. Try reloading the video or selecting a different language.",
          }
    );
  })
  .post("/clip", zValidator("json", clipRequest, onInvalid), (c) => {
    const { push, ...req } = c.req.valid("json");
    const job = enqueue(req, push);
    if (!job) return c.json({ error: "Server busy, too many clips queued. Try again later." }, 429);
    return c.json({ jobId: job.id, status: job.status });
  })
  .get("/job", zValidator("query", jobQuery, onInvalid), (c) => {
    const job = getJob(c.req.valid("query").id);
    return job ? c.json(job) : c.json({ error: "Job not found" }, 404);
  })
  // Live job updates. Stream ends after the final state; the client closes on it too.
  .get("/job/events", zValidator("query", jobQuery, onInvalid), (c) => {
    const id = c.req.valid("query").id;
    if (!getJob(id)) return c.json({ error: "Job not found" }, 404);

    return streamSSE(c, async (stream) => {
      await new Promise<void>((resolve) => {
        // Chain writes so the final event is flushed before the stream closes.
        let writes = Promise.resolve();
        const send = (job: JobView) => {
          // A write after client disconnect rejects; onAbort already cleaned up.
          writes = writes.then(() => stream.writeSSE({ data: JSON.stringify(job) })).catch(() => {});
          if (isFinal(job)) writes.then(finish);
        };
        // Subscribe before reading current state so no update falls in between.
        const unwatch = watchJob(id, send);
        // Keep the connection alive through cloudflared / Bun idle timeouts.
        const ping = setInterval(() => {
          writes = writes.then(() => stream.writeSSE({ event: "ping", data: "" })).catch(() => {});
        }, 25_000);
        const finish = () => {
          unwatch();
          clearInterval(ping);
          resolve();
        };
        stream.onAbort(finish);
        const current = getJob(id);
        if (current) send(current);
        else finish();
      });
    });
  })
  .get("/features", async (c) =>
    c.json({ ai: aiEnabled, trending: trendingEnabled, autoFrame: await autoFrameAvailable(), youtubeUpload: youtubeUploadEnabled, build: BUILD_ID })
  )
  .get("/trending", zValidator("query", trendingQuery, onInvalid), async (c) => {
    if (!trendingEnabled) return c.json({ error: "Trending not configured" }, 503);
    try {
      return c.json(await getTrending(c.req.valid("query").category));
    } catch (err) {
      return c.json({ error: `Failed to load trending: ${errorMessage(err)}` }, 502);
    }
  })
  // Idempotent: first call starts the background analysis, later calls poll its status.
  .post("/ai-moments", zValidator("json", aiRequest, onInvalid), async (c) => {
    if (!aiEnabled) return c.json({ error: "AI not configured" }, 503);
    const { videoId, lang, preferShort, fresh } = c.req.valid("json");
    return c.json(await aiMoments(videoId, lang, preferShort, fresh));
  })
  // Idempotent like /ai-moments: "Preview framing" downloads + face-scans the range in the background.
  .post("/framing", zValidator("json", framingRequest, onInvalid), async (c) => {
    if (!(await autoFrameAvailable())) return c.json({ error: "Follow faces is not installed on this server" }, 503);
    return c.json(previewFraming(c.req.valid("json")));
  })
  // Saved custom subtitle style, per account (follows the user across devices).
  .get("/subtitle-style", (c) => {
    const row = settings.get.get({ email: accountKey(c) });
    // Re-validate: a row written before a schema change must not reach ffmpeg/ASS unchecked.
    const parsed = row ? customSubtitleConfig.safeParse(JSON.parse(row.config)) : null;
    return c.json({ config: parsed?.success ? parsed.data : null });
  })
  .put("/subtitle-style", zValidator("json", subtitleStyleBody, onInvalid), (c) => {
    const { config } = c.req.valid("json");
    settings.put.run({ email: accountKey(c), config: JSON.stringify(config), now: Date.now() });
    return c.json({ config });
  })
  // yt-dlp cookies (Settings). Server-wide; the content never leaves the server, only status.
  .get("/settings/cookies", async (c) => c.json(await cookieStatus()))
  .put("/settings/cookies", zValidator("json", cookiesBody, onInvalid), async (c) => {
    try {
      return c.json(await saveCookies(c.req.valid("json").text));
    } catch (err) {
      return c.json({ error: errorMessage(err) }, 400);
    }
  })
  .delete("/settings/cookies", async (c) => c.json(await deleteCookies()))
  // Saved clip presets, per account; saving under an existing name replaces it.
  .get("/presets", (c) => c.json({ presets: listPresets(accountKey(c)) }))
  .put("/presets", zValidator("json", clipPreset, onInvalid), (c) => {
    const preset = c.req.valid("json");
    const email = accountKey(c);
    if (presets.count.get({ email, name: preset.name })!.n >= MAX_PRESETS)
      return c.json({ error: `Up to ${MAX_PRESETS} presets. Delete one first.` }, 400);
    presets.put.run({ email, name: preset.name, config: JSON.stringify(preset), now: Date.now() });
    return c.json({ presets: listPresets(email) });
  })
  .delete("/presets", zValidator("query", presetQuery, onInvalid), (c) => {
    const email = accountKey(c);
    presets.delete.run({ email, name: c.req.valid("query").name });
    return c.json({ presets: listPresets(email) });
  })
  // YouTube upload: connect/callback/disconnect, then upload per finished clip (title etc. from /clip-metadata).
  .route("/youtube", youtubeOauth)
  .get("/youtube", (c) => c.json({ connected: youtubeUploadEnabled && isConnected(accountKey(c)) }))
  .post("/clip-metadata", zValidator("json", clipJobBody, onInvalid), async (c) => {
    if (!aiEnabled) return c.json({ error: "AI not configured" }, 503);
    const { jobId, fresh } = c.req.valid("json");
    const clip = finishedClip(jobId);
    if (!clip) return c.json({ error: "Clip expired or not finished" }, 404);
    try {
      return c.json(await clipMetadata(jobId, clip.req, fresh));
    } catch (err) {
      return c.json({ error: errorMessage(err) }, 502);
    }
  })
  .post("/thumbnail-text", zValidator("json", clipJobBody, onInvalid), async (c) => {
    if (!aiEnabled) return c.json({ error: "AI not configured" }, 503);
    const { jobId, fresh } = c.req.valid("json");
    const clip = finishedClip(jobId);
    if (!clip) return c.json({ error: "Clip expired or not finished" }, 404);
    try {
      return c.json(await thumbnailTexts(jobId, clip.req, fresh));
    } catch (err) {
      return c.json({ error: errorMessage(err) }, 502);
    }
  })
  // Subtitle-free frames saved while the clip was encoded, for the thumbnail maker.
  .get("/clip-frames", zValidator("query", uploadQuery, onInvalid), async (c) => {
    const jobId = c.req.valid("query").jobId;
    const clip = finishedClip(jobId);
    if (!clip) return c.json({ error: "Clip expired or not finished" }, 404);
    return c.json(await clipFrames(jobId, clip.req));
  })
  // Idempotent like /ai-moments: first call starts the upload, GET polls it.
  .post("/youtube/upload", zValidator("json", youtubeUpload, onInvalid), (c) => {
    if (!youtubeUploadEnabled) return c.json({ error: "YouTube upload not configured" }, 503);
    const { jobId, ...meta } = c.req.valid("json");
    const account = accountKey(c);
    if (!isConnected(account)) return c.json({ error: "Connect YouTube first" }, 409);
    const clip = finishedClip(jobId);
    if (!clip) return c.json({ error: "Clip expired or not finished" }, 404);
    return c.json(startUpload(account, jobId, clip.outputPath, meta));
  })
  .get("/youtube/upload", zValidator("query", uploadQuery, onInvalid), (c) => {
    const status = uploadStatus(accountKey(c), c.req.valid("query").jobId);
    return status ? c.json(status) : c.json({ error: "No upload for this clip" }, 404);
  })
  .get("/push/key", (c) =>
    pushPublicKey ? c.json({ publicKey: pushPublicKey }) : c.json({ error: "Push not configured" }, 404)
  );

assertAuthConfig();

// Order matters: /api/auth stays public, everything registered after the guards needs a session.
// Static files (the app shell) stay public so the sign-in screen can load.
const app = new Hono()
  // nosniff, X-Frame-Options SAMEORIGIN (clickjacking), HSTS, COOP/CORP. The YouTube embed needs
  // to see our origin as referrer, so not Hono's default no-referrer.
  .use("*", secureHeaders({ referrerPolicy: "strict-origin-when-cross-origin" }))
  .route("/api/auth", authApi)
  .use("/api/*", requireAuth)
  .use("/clips/*", requireAuth)
  .route("/api", api)
  .get("/clips/:name{[0-9a-f-]{36}\\.jpg}", async (c) => {
    const id = c.req.param("name").slice(0, -4);
    const path = await clipThumbnail(id);
    if (!path) return c.notFound();
    return new Response(Bun.file(path), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  })
  .get("/clips/:dir{[0-9a-f-]{36}-frames}/:file{\\d{3}\\.jpg}", async (c) => {
    const file = Bun.file(join(config.clipsDir, c.req.param("dir"), c.req.param("file")));
    if (!(await file.exists())) return c.notFound();
    return new Response(file, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  })
  .get("/clips/:name{[0-9a-f-]{36}\\.mp4}", async (c) => {
    const name = c.req.param("name");
    const file = Bun.file(join(config.clipsDir, name));
    if (!(await file.exists())) return c.json({ error: "Clip expired or not found" }, 404);
    return new Response(file, {
      headers: { "Content-Type": "video/mp4", "Content-Disposition": `attachment; filename="clip_${name}"` },
    });
  })
  // Production: built Svelte app. In dev, Vite serves it and proxies /api + /clips here.
  .use("/*", serveStatic({ root: config.webDir }));

await initJobs();

export default {
  port: config.port,
  hostname: config.hostname,
  fetch: app.fetch,
  // /video-info waits on yt-dlp for up to 45s; Bun's default idle timeout is 10s.
  idleTimeout: 120,
};

console.log(`[server] http://${config.hostname}:${config.port}`);
