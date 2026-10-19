import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { BANNER_RATIOS, bannerBox, SHORTS_H, SHORTS_W, type Banner } from "$shared/banner";
import { hasText, legacyTexts, overlayAss } from "$shared/overlay";
import { srtToAss } from "$shared/subtitle-styles";
import type { ClipRequest } from "$shared/types";
import { planCrop, type FaceScan, type FramingStatus } from "$shared/framing";
import { autoFrameAvailable, cropX, scanFaces } from "./autoframe";
import { config } from "./config";
import { run } from "./run";
import { youtubeUrl, ytdlp } from "./video-info";

/**
 * Download segment → (optional) styled subtitles → ffmpeg → clips/<jobId>.mp4.
 * Output is written in a scratch dir and renamed in, so /clips never serves a partial file.
 */
export async function processClip(
  jobId: string,
  req: ClipRequest,
  progress: (msg: string) => void,
  warn: (msg: string) => void = () => {}
): Promise<string> {
  const workDir = join(config.workDir, jobId);
  const url = youtubeUrl(req.videoId);
  const outName = `${jobId}.mp4`;
  const seconds = req.endTime - req.startTime;

  await mkdir(workDir, { recursive: true });
  try {
    progress("Downloading video segment...");
    await downloadSegment(workDir, req);

    const hasSubs = req.subtitleLang !== "none" && (await writeSubtitles(workDir, url, req, progress));

    const texts = req.texts ?? legacyTexts(req.overlay ?? {});
    const withText = hasText(texts);
    if (withText) await Bun.write(join(workDir, "overlay.ass"), overlayAss(texts, req.format === "shorts", req.format === "shorts" ? req.banner : null));

    const cropX = req.format === "shorts" ? await shortsCropX(workDir, req, progress, warn) : null;
    progress("Processing video...");
    await mkdir(join(workDir, "frames"));
    await run(ffmpegArgs(req, cropX, hasSubs, withText), { timeoutMs: 300_000 + seconds * 4_000, cwd: workDir });
    await rename(join(workDir, "frames"), join(config.clipsDir, `${jobId}-frames`));
    await rename(join(workDir, "out.mp4"), join(config.clipsDir, outName));
    return outName;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

type Segment = Pick<ClipRequest, "videoId" | "startTime" | "endTime">;

/** <workDir>/raw.mp4 = the requested range of the video, stream copied. */
async function downloadSegment(workDir: string, req: Segment): Promise<void> {
  // Stream copy, no re-encode: the file starts at the keyframe before startTime and an MP4 edit
  // list hides that pre-roll, so ffmpeg and OpenCV both decode from exactly startTime (measured:
  // 10 s section = 601 frames in both). ffmpegArgs() then does the clip's only encode; cutting
  // with --force-keyframes-at-cuts encoded every clip twice on the i3.
  // H.264 only: plain [ext=mp4] picks AV1, which the OpenCV wheel can't decode and the i3
  // decodes slowly.
  await run(
    ytdlp(
      "--download-sections", `*${req.startTime}-${req.endTime}`,
      "-f", "bestvideo[height<=1080][vcodec^=avc1]+bestaudio[ext=m4a]/best[height<=1080][vcodec^=avc1]/best[height<=1080]/best",
      "--merge-output-format", "mp4",
      "-o", "raw.mp4",
      youtubeUrl(req.videoId),
    ),
    { timeoutMs: 180_000 + (req.endTime - req.startTime) * 2_000, cwd: workDir }
  );
}

/** At most this many thumbnail frames per clip (one per second for clips up to 2 minutes). */
const MAX_FRAMES = 120;
/** Seconds of source between saved thumbnail frames. */
export const frameEvery = (req: Segment) => Math.max(1, Math.ceil((req.endTime - req.startTime) / MAX_FRAMES));

/**
 * ffmpeg argv for raw.mp4 -> out.mp4 + frames/NNN.jpg. Always runs, even with no filters: raw.mp4
 * is a stream copy whose pre-roll is hidden only by an edit list, which not every player or upload
 * pipeline honours. Order matters: crop (its `n` matches the face scan) and subtitles (source
 * timing) run before setpts changes the clock, so neither needs rescaling for speed.
 * The picture is split after crop/scale: one branch gets subtitles and becomes the clip, the other
 * stays clean and is sampled into JPGs for the thumbnail maker (no second encode of the clip).
 */
export function ffmpegArgs(req: ClipRequest, cropX: string | null, hasSubs: boolean, hasText = false): string[] {
  const speed = req.speed ?? 1;
  // 720x1280, not 1080x1920: a 9:16 crop of 1080p is only 608 px wide, so 1080 wide added ~2.25x
  // the pixels to encode and no detail. ASS PlayRes is virtual, libass scales it to the frame.
  const frame =
    cropX === null ? "[0:v]" :
    req.banner ? bannerFrame(req.banner, cropX) :
    `[0:v]crop=ih*9/16:ih:'${cropX}':0,scale=${SHORTS_W}:${SHORTS_H},`;
  const clip: string[] = [];
  // Relative path (cwd = workDir) avoids ffmpeg filter-graph escaping of absolute paths.
  if (hasSubs) clip.push("ass=subs.ass");
  // Text layers on top of the subtitles; clip only, thumbnail frames stay clean.
  if (hasText) clip.push("ass=overlay.ass");
  if (speed !== 1) clip.push(`setpts=PTS/${speed}`);
  // Thumbnails: YouTube's 1280x720 for landscape; Shorts frames are already 720x1280.
  const thumb = [`fps=1/${frameEvery(req)}`, ...(cropX === null ? ["scale=1280:-2"] : [])];
  const graph = `${frame}split=2[clip][thumb];[clip]${clip.join(",") || "null"}[v];[thumb]${thumb.join(",")}[t]`;

  return [
    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
    "-i", "raw.mp4",
    "-filter_complex", graph,
    "-map", "[v]", "-map", "0:a?",
    // 2x on a 60 fps source would be 120 fps, which phones and social apps reject.
    ...(speed !== 1 ? ["-af", `atempo=${speed}`, "-fpsmax", "60"] : []),
    "-c:v", "libx264", "-preset", config.ffmpegPreset, "-crf", "23",
    "-c:a", "aac", "-b:a", "128k",
    "-movflags", "+faststart",
    "out.mp4",
    "-map", "[t]", "-q:v", "3", "frames/%03d.jpg",
  ];
}

/**
 * Banner layout, ending in an open chain for split=2. The video box is padded onto the 720x1280
 * canvas and the gradient bands are laid over it above and below: the video stays the main input
 * of overlay, so the clip keeps its frame rate. The gradient is drawn once (speed=0, one frame);
 * overlay repeats an ended input's last frame. Crop width = box ratio, so the face-follow `x`
 * expression (in `ow`) works unchanged.
 */
function bannerFrame(banner: Banner, cropX: string): string {
  const [rw, rh] = BANNER_RATIOS[banner.ratio];
  const box = bannerBox(banner.ratio);
  const below = box.y + box.h;
  const colour = (hex: string) => `0x${hex.slice(1)}`;
  return [
    `[0:v]crop=ih*${rw}/${rh}:ih:'${cropX}':0,scale=${box.w}:${box.h},pad=${SHORTS_W}:${SHORTS_H}:0:${box.y}[box]`,
    // No speed=0: ffmpeg < 7 rejects it (min > 0). One frame at t=0 never rotates anyway.
    `gradients=s=${SHORTS_W}x${SHORTS_H}:c0=${colour(banner.top)}:c1=${colour(banner.bottom)}:x0=0:y0=0:x1=0:y1=${SHORTS_H},trim=end_frame=1,split=2[bgt][bgb]`,
    `[bgt]crop=${SHORTS_W}:${box.y}:0:0[top]`,
    `[bgb]crop=${SHORTS_W}:${SHORTS_H - below}:0:${below}[bottom]`,
    `[box][top]overlay=0:0[boxtop]`,
    `[boxtop][bottom]overlay=0:${below},`,
  ].join(";");
}

/** Saved thumbnail frames of a finished clip, with their time (seconds into the clip's source). */
export async function clipFrames(jobId: string, req: Segment): Promise<{ frames: { t: number; url: string }[] }> {
  const dir = `${jobId}-frames`;
  // Clips made before frames were saved have no folder: an empty list, the UI says so.
  const names = (await readdir(join(config.clipsDir, dir)).catch(() => [] as string[])).filter((n) => /^\d{3}\.jpg$/.test(n)).sort();
  const every = frameEvery(req);
  return { frames: names.map((name, i) => ({ t: i * every, url: `/clips/${dir}/${name}` })) };
}

/** Crop x for the 9:16 window: face-following when asked and available, else the manual position. */
async function shortsCropX(
  workDir: string,
  req: ClipRequest,
  progress: (msg: string) => void,
  warn: (msg: string) => void
): Promise<string> {
  const fallback = req.cropX ?? 0.5;
  const manual = cropX([{ n: 0, center: fallback }]);
  if (!req.autoFrame) return manual;
  // Falling back is not fatal, but it must not be silent: the user asked for follow faces.
  if (!(await autoFrameAvailable())) {
    warn("Follow faces is not installed on the server (Python with OpenCV), so the manual crop position was used.");
    return manual;
  }
  progress("Finding faces...");
  try {
    // Reuse the scan from "Preview framing" (same range = same file = same frame numbers).
    const scan = cachedScan(req) ?? (await scanSegment(workDir, req));
    const keys = planCrop(scan, fallback);
    if (keys.every((k) => k.center === fallback)) warn("No steady face found in this range, so the manual crop position was used.");
    return cropX(keys);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[clip] auto-frame skipped: ${reason}`);
    warn(`Face scan failed (${reason.slice(0, 160)}), so the manual crop position was used.`);
    return manual;
  }
}

// ~0.5x realtime measured on 2 fast cores; budget 2x realtime for the i3.
const scanSegment = (workDir: string, req: Segment) =>
  scanFaces(join(workDir, "raw.mp4"), 60_000 + (req.endTime - req.startTime) * 2000);

const FRAMING_TTL_MS = 3_600_000; // same as clips: long enough to preview, tweak, then render
const framings = new Map<string, { result: FramingStatus; at: number }>();
let framingRunning = false;
let framingWaiting: { key: string; req: Segment } | null = null;
const segmentKey = (r: Segment) => `${r.videoId}:${r.startTime}:${r.endTime}`;

function cachedScan(req: Segment): FaceScan | null {
  const hit = framings.get(segmentKey(req));
  return hit?.result.status === "done" ? hit.result.scan : null;
}

/**
 * "Preview framing": download the range and scan faces so the editor can show the real crop path.
 * Idempotent like /ai-moments (the tunnel cuts requests at 100 s): first call starts, later calls
 * poll. One scan at a time: the i3 has 2 cores and may be encoding a clip too. The editor starts
 * this by itself when the range settles, so only the NEWEST waiting request is kept: dragging the
 * range must not queue a download per step.
 */
export function previewFraming(req: Segment): FramingStatus {
  const now = Date.now();
  for (const [k, v] of framings) if (v.result.status !== "pending" && now - v.at > FRAMING_TTL_MS) framings.delete(k);
  const key = segmentKey(req);
  const existing = framings.get(key);
  if (existing && existing.result.status !== "error") return existing.result;

  if (framingWaiting) framings.delete(framingWaiting.key); // superseded; a poll for it starts it again
  framings.set(key, { result: { status: "pending" }, at: now });
  framingWaiting = { key, req };
  void drainFraming();
  return { status: "pending" };
}

async function drainFraming() {
  if (framingRunning) return;
  framingRunning = true;
  while (framingWaiting) {
    const { key, req } = framingWaiting;
    framingWaiting = null;
    const workDir = join(config.workDir, `framing-${crypto.randomUUID()}`);
    let result: FramingStatus;
    try {
      await mkdir(workDir, { recursive: true });
      await downloadSegment(workDir, req);
      result = { status: "done", scan: await scanSegment(workDir, req) };
    } catch (err) {
      console.warn(`[clip] framing preview failed: ${err instanceof Error ? err.message : err}`);
      result = { status: "error", error: "Could not scan this range for faces. Try again, or clip it and check the result." };
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
    framings.set(key, { result, at: Date.now() });
  }
  framingRunning = false;
}

const thumbnailJobs = new Map<string, Promise<string | null>>();

/** Render and cache the first video frame for Clips cards, including older clips. */
export async function clipThumbnail(jobId: string): Promise<string | null> {
  const imagePath = join(config.clipsDir, `${jobId}.jpg`);
  if (await Bun.file(imagePath).exists()) return imagePath;
  const pending = thumbnailJobs.get(jobId);
  if (pending) return pending;

  const job = (async () => {
    const videoPath = join(config.clipsDir, `${jobId}.mp4`);
    if (!(await Bun.file(videoPath).exists())) return null;
    const tempPath = join(config.clipsDir, `${jobId}.${crypto.randomUUID()}.jpg`);
    try {
      await run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", videoPath,
          "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "3", tempPath],
        { timeoutMs: 15_000 }
      );
      const { atime, mtime } = await stat(videoPath);
      await utimes(tempPath, atime, mtime); // Expire with the clip, not an hour after first viewing.
      await rename(tempPath, imagePath);
      return imagePath;
    } catch (error) {
      console.warn(`[clip] thumbnail skipped: ${error instanceof Error ? error.message : error}`);
      await rm(tempPath, { force: true });
      return null;
    }
  })();
  thumbnailJobs.set(jobId, job);
  try { return await job; }
  finally { thumbnailJobs.delete(jobId); }
}

/** Fetch SRT, shift to clip-relative time, convert to styled ASS. Subtitle failure is non-fatal. */
async function writeSubtitles(
  workDir: string,
  url: string,
  req: ClipRequest,
  progress: (msg: string) => void
): Promise<boolean> {
  progress("Downloading subtitles...");
  try {
    await run(
      ytdlp(
        "--skip-download",
        "--write-sub", "--write-auto-sub",
        "--sub-lang", req.subtitleLang,
        "--sub-format", "srt", "--convert-subs", "srt",
        "-o", "subs",
        url,
      ),
      { timeoutMs: 30_000, cwd: workDir }
    );
    const srtName = (await readdir(workDir)).find((f) => f.endsWith(".srt"));
    if (!srtName) return false;

    const srt = await Bun.file(join(workDir, srtName)).text();
    // A positive delay moves cues later: same as cutting the subtitles that much earlier.
    const shifted = shiftSrt(srt, req.startTime - (req.subtitleDelay ?? 0));
    const ass = srtToAss(shifted, req.subtitleStyle, req.format === "shorts", req.customSubtitleConfig, req.wordAnimation, req.wordPosition);
    await Bun.write(join(workDir, "subs.ass"), ass);
    return true;
  } catch (err) {
    console.warn(`[clip] subtitles skipped: ${err instanceof Error ? err.message : err}`);
    return false;
  }
}

/** Shift SRT cues by -offset seconds, dropping cues that end before 0. */
export function shiftSrt(srt: string, offset: number): string {
  const out: string[] = [];
  for (const block of srt.trim().split(/\n\n+/)) {
    const lines = block.split("\n");
    const t = lines.findIndex((l) => l.includes("-->"));
    if (t === -1) continue;

    const [startStr, endStr] = lines[t].split("-->");
    const start = parseSrtTime(startStr.trim()) - offset;
    const end = parseSrtTime(endStr.trim()) - offset;
    const text = lines.slice(t + 1);
    if (end <= 0 || text.length === 0) continue;

    out.push(`${out.length + 1}\n${formatSrtTime(Math.max(0, start))} --> ${formatSrtTime(end)}\n${text.join("\n")}`);
  }
  return out.join("\n\n") + "\n";
}

function parseSrtTime(s: string): number {
  const m = s.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
}

function formatSrtTime(sec: number): string {
  const totalMs = Math.round(sec * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor((totalMs % 3_600_000) / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(totalMs % 1000, 3)}`;
}
