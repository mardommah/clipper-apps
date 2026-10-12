import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { srtToAss } from "$shared/subtitle-styles";
import type { ClipRequest } from "$shared/types";
import { autoFrameAvailable, cropX, planCrop, scanFaces } from "./autoframe";
import { config } from "./config";
import { run } from "./run";
import { youtubeUrl } from "./video-info";

/**
 * Download segment → (optional) styled subtitles → ffmpeg → clips/<jobId>.mp4.
 * Output is written in a scratch dir and renamed in, so /clips never serves a partial file.
 */
export async function processClip(
  jobId: string,
  req: ClipRequest,
  progress: (msg: string) => void
): Promise<string> {
  const workDir = join(config.workDir, jobId);
  const url = youtubeUrl(req.videoId);
  const outName = `${jobId}.mp4`;

  // Scale with length: --force-keyframes-at-cuts re-encodes the segment, slow on the i3.
  const seconds = req.endTime - req.startTime;

  await mkdir(workDir, { recursive: true });
  try {
    progress("Downloading video segment...");
    await run(
      [
        "yt-dlp",
        "--download-sections", `*${req.startTime}-${req.endTime}`,
        "-f", "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best",
        "--merge-output-format", "mp4",
        "--force-keyframes-at-cuts",
        // That cut re-encode otherwise runs with ffmpeg defaults (libx264 medium): a 60 s 1080p
        // clip outran a 546 s timeout on the i3. Same encoder settings as ffmpegArgs().
        "--downloader-args", `ffmpeg_o:-c:v libx264 -preset ${config.ffmpegPreset} -crf 23`,
        "-o", "raw.mp4",
        url,
      ],
      { timeoutMs: 180_000 + seconds * 6_000, cwd: workDir }
    );

    const hasSubs = req.subtitleLang !== "none" && (await writeSubtitles(workDir, url, req, progress));

    const cropX = req.format === "shorts" ? await shortsCropX(workDir, req, progress) : null;
    const args = ffmpegArgs(req, cropX, hasSubs);

    if (args) {
      progress("Processing video...");
      await run(args, { timeoutMs: 300_000 + seconds * 4_000, cwd: workDir });
      await rename(join(workDir, "out.mp4"), join(config.clipsDir, outName));
    } else {
      await rename(join(workDir, "raw.mp4"), join(config.clipsDir, outName));
    }
    return outName;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

/**
 * ffmpeg argv for raw.mp4 -> out.mp4, or null when the download can be served as is.
 * Order matters: crop (its `n` matches the face scan) and subtitles (source timing) run before
 * setpts changes the clock, so neither needs rescaling for speed.
 */
export function ffmpegArgs(req: ClipRequest, cropX: string | null, hasSubs: boolean): string[] | null {
  const speed = req.speed ?? 1;
  const video: string[] = [];
  if (cropX !== null) video.push(`crop=ih*9/16:ih:'${cropX}':0`, "scale=1080:1920");
  // Relative path (cwd = workDir) avoids ffmpeg filter-graph escaping of absolute paths.
  if (hasSubs) video.push("ass=subs.ass");
  if (speed !== 1) video.push(`setpts=PTS/${speed}`);
  if (video.length === 0) return null;

  return [
    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
    "-i", "raw.mp4",
    "-vf", video.join(","),
    // 2x on a 60 fps source would be 120 fps, which phones and social apps reject.
    ...(speed !== 1 ? ["-af", `atempo=${speed}`, "-fpsmax", "60"] : []),
    "-c:v", "libx264", "-preset", config.ffmpegPreset, "-crf", "23",
    "-c:a", "aac", "-b:a", "128k",
    "-movflags", "+faststart",
    "out.mp4",
  ];
}

/** Crop x for the 9:16 window: face-following when asked and available, else the manual position. */
async function shortsCropX(workDir: string, req: ClipRequest, progress: (msg: string) => void): Promise<string> {
  const fallback = req.cropX ?? 0.5;
  if (req.autoFrame && (await autoFrameAvailable())) {
    progress("Finding faces...");
    try {
      // ~0.5x realtime measured on 2 fast cores; budget 2x realtime for the i3.
      const scan = await scanFaces(join(workDir, "raw.mp4"), 60_000 + (req.endTime - req.startTime) * 2000);
      return cropX(planCrop(scan, fallback));
    } catch (err) {
      console.warn(`[clip] auto-frame skipped: ${err instanceof Error ? err.message : err}`);
    }
  }
  return cropX([{ start: 0, center: fallback }]);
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
      [
        "yt-dlp", "--skip-download",
        "--write-sub", "--write-auto-sub",
        "--sub-lang", req.subtitleLang,
        "--sub-format", "srt", "--convert-subs", "srt",
        "-o", "subs",
        url,
      ],
      { timeoutMs: 30_000, cwd: workDir }
    );
    const srtName = (await readdir(workDir)).find((f) => f.endsWith(".srt"));
    if (!srtName) return false;

    const srt = await Bun.file(join(workDir, srtName)).text();
    // A positive delay moves cues later: same as cutting the subtitles that much earlier.
    const shifted = shiftSrt(srt, req.startTime - (req.subtitleDelay ?? 0));
    const ass = srtToAss(shifted, req.subtitleStyle, req.format === "shorts", req.customSubtitleConfig);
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
