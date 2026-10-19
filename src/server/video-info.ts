import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Chapter, VideoInfo } from "$shared/types";
import { config } from "./config";
import { run } from "./run";

interface YtDlpInfo {
  title: string;
  duration: number;
  uploader_id?: string | null;
  channel?: string | null;
  chapters?: { title: string; start_time: number; end_time: number }[];
  subtitles?: Record<string, unknown>;
  automatic_captions?: Record<string, unknown>;
  heatmap?: { start_time: number; end_time: number; value: number }[] | null;
}

export const youtubeUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;

/** yt-dlp argv; every call goes through here so the cookies (when saved) reach all of them. */
export const ytdlp = (...args: string[]) =>
  ["yt-dlp", ...(existsSync(config.ytdlpCookies) ? ["--cookies", config.ytdlpCookies] : []), ...args];

/**
 * Metadata + transcript SRTs, cached on disk so /api/viral-moments needs no
 * further YouTube requests.
 */
export async function getVideoInfo(videoId: string): Promise<VideoInfo> {
  const subsDir = join(config.subsDir, videoId);
  const infoPath = join(subsDir, "info.json");
  await mkdir(subsDir, { recursive: true });

  const stdout = await run(ytdlp("--dump-json", "--skip-download", youtubeUrl(videoId)), {
    timeoutMs: 45_000,
  });
  const data: YtDlpInfo = JSON.parse(stdout);
  await Bun.write(infoPath, stdout);

  // Only real transcripts: manual subs + original-language auto captions ("en-orig").
  // --all-subs would also pull hundreds of machine translations ("ab-en", ...) and get
  // the IP rate-limited (HTTP 429) by YouTube.
  const langs = [
    ...Object.keys(data.subtitles ?? {}).filter((l) => l !== "live_chat"),
    ...Object.keys(data.automatic_captions ?? {}).filter((l) => l.endsWith("-orig")),
  ];
  if (langs.length > 0) {
    // --load-info-json reuses the metadata above instead of fetching the page again.
    await run(
      ytdlp(
        "--load-info-json", infoPath, "--skip-download",
        "--write-sub", "--write-auto-sub", "--sub-langs", langs.join(","),
        "--sub-format", "srt", "--convert-subs", "srt",
        "-o", join(subsDir, "%(id)s"),
      ),
      { timeoutMs: 45_000 }
    ).catch((err) => console.warn(`[video-info] subtitles skipped: ${err.message}`));
  }

  // "ID.zh-Hans.srt" → "zh-Hans", "ID.en-orig.srt" → "en"
  const downloaded = [
    ...new Set(
      (await readdir(subsDir))
        .filter((f) => f.endsWith(".srt"))
        .map((f) => langOf(f).replace(/-orig$/, ""))
        .filter(Boolean)
    ),
  ];

  const allLangs = [
    ...new Set([
      ...downloaded,
      ...Object.keys(data.subtitles ?? {}),
      ...Object.keys(data.automatic_captions ?? {}),
    ]),
  ];

  const chapters: Chapter[] = (data.chapters ?? []).map((ch) => ({
    title: ch.title,
    startTime: ch.start_time,
    endTime: ch.end_time,
  }));

  return {
    title: data.title,
    channel: (data.uploader_id?.startsWith("@") ? data.uploader_id : data.channel) ?? "",
    duration: data.duration,
    chapters,
    hasSubtitles: allLangs.length > 0,
    subtitleLanguages: allLangs,
    downloadedSubtitles: downloaded,
    heatmap: (data.heatmap ?? []).map((p) => ({ startTime: p.start_time, endTime: p.end_time, value: p.value })),
  };
}

const langOf = (srtFile: string) => srtFile.slice(0, -4).split(".").slice(1).join(".");

/**
 * Cached SRT for videoId + lang; exact match first, then base language ("en" ↔ "en-US").
 * Without lang: the spoken language (auto captions "*-orig"), else any cached transcript;
 * manual subs are often translations ("de-DE" sorts before "en-orig").
 */
export async function readCachedSrt(videoId: string, lang?: string): Promise<string | null> {
  const subsDir = join(config.subsDir, videoId);
  let files: string[];
  try {
    files = await readdir(subsDir);
  } catch {
    return null;
  }

  const srts = files.filter((f) => f.endsWith(".srt"));
  if (lang === undefined) {
    const spoken = srts.find((f) => langOf(f).endsWith("-orig")) ?? srts[0];
    return spoken ? Bun.file(join(subsDir, spoken)).text() : null;
  }
  const base = lang.split("-")[0];
  const match =
    srts.find((f) => langOf(f) === lang) ??
    srts.find((f) => langOf(f) === base || langOf(f).startsWith(`${base}-`));

  return match ? Bun.file(join(subsDir, match)).text() : null;
}

/** Video title from the info.json cached by getVideoInfo (same 6h TTL as the subtitles). */
export async function readCachedTitle(videoId: string): Promise<string | null> {
  try {
    const { title } = (await Bun.file(join(config.subsDir, videoId, "info.json")).json()) as YtDlpInfo;
    return title || null;
  } catch {
    return null;
  }
}
