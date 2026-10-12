import type { TrendingCategory, TrendingVideo } from "$shared/types";
import { config } from "./config";

/**
 * Home page "trending" lists from YouTube Data API v3 (free quota 10,000 units/day).
 *  - podcast tabs: search.list for long "podcast" videos in the region's language from the
 *    last N days, by views (100 units/call → cached 2h). The popularity chart has no podcast
 *    category: measured 2026-10, "People & Blogs" in ID returned 2 videos.
 *  - all: chart=mostPopular (1 unit/call → cached 30 min), Shorts filtered out.
 * A stale list is served if YouTube errors, so the home page never goes blank.
 */

export const trendingEnabled = config.youtube.apiKey !== "";

const SOURCES: Record<TrendingCategory, { kind: "search"; days: number } | { kind: "chart" }> = {
  podcast: { kind: "search", days: 7 },
  "podcast-month": { kind: "search", days: 30 },
  all: { kind: "chart" },
};
const CACHE_MS = { search: 2 * 60 * 60 * 1000, chart: 30 * 60 * 1000 };
// Nothing to clip out of a Short. Live streams report 0 and stay.
const MIN_DURATION_S = 180;
const API = "https://www.googleapis.com/youtube/v3";

const cache = new Map<TrendingCategory, { videos: TrendingVideo[]; fetchedAt: number }>();

export async function getTrending(category: TrendingCategory) {
  const source = SOURCES[category];
  const hit = cache.get(category);
  const region = config.youtube.region;
  if (hit && Date.now() - hit.fetchedAt < CACHE_MS[source.kind]) return { ...hit, region };

  try {
    const found = source.kind === "search" ? await searchPodcasts(source.days) : await mostPopular();
    // Language fields are only for filtering; don't send them to the browser.
    const videos = found.map(({ audioLanguage: _a, metaLanguage: _m, ...v }) => v);
    const entry = { videos, fetchedAt: Date.now() };
    cache.set(category, entry);
    return { ...entry, region };
  } catch (err) {
    if (hit) {
      console.warn(`[trending] serving stale ${category}: ${err instanceof Error ? err.message : err}`);
      return { ...hit, region };
    }
    throw err;
  }
}

async function searchPodcasts(days: number): Promise<VideoWithLang[]> {
  const found = await youtube<{ items?: { id: { videoId: string } }[] }>("search", {
    part: "id",
    type: "video",
    q: "podcast",
    regionCode: config.youtube.region,
    relevanceLanguage: config.youtube.language,
    videoDuration: "long", // > 20 min
    order: "viewCount",
    publishedAfter: new Date(Date.now() - days * 86_400_000).toISOString(),
    maxResults: "50", // about half survive the language filter
  });
  const ids = (found.items ?? []).map((i) => i.id.videoId);
  if (ids.length === 0) return [];
  // search.list has no duration/views/language; one videos.list call (1 unit) fills them in.
  const videos = await details({ id: ids.join(",") });
  return videos
    .filter((v) => speaks(v, config.youtube.language))
    .sort((a, b) => b.views - a.views)
    .slice(0, 24);
}

/**
 * relevanceLanguage is only a ranking hint — measured: half of the "podcast" results for
 * ID/id were English, Spanish, Hindi... Prefer the audio language; fall back to the metadata
 * language when the audio one is missing or "zxx" (not set).
 */
export function speaks(v: Pick<VideoWithLang, "audioLanguage" | "metaLanguage">, lang: string): boolean {
  const audio = v.audioLanguage;
  if (audio && audio !== "zxx") return audio.split("-")[0] === lang;
  return v.metaLanguage?.split("-")[0] === lang;
}

type VideoWithLang = TrendingVideo & { audioLanguage?: string; metaLanguage?: string };

async function mostPopular(): Promise<VideoWithLang[]> {
  const videos = await details({ chart: "mostPopular", regionCode: config.youtube.region, maxResults: "50" });
  return videos.filter((v) => v.duration === 0 || v.duration >= MIN_DURATION_S).slice(0, 24);
}

interface ApiVideo {
  id: string;
  snippet: {
    title: string;
    channelTitle: string;
    publishedAt: string;
    thumbnails: Record<string, { url: string } | undefined>;
    defaultAudioLanguage?: string;
    defaultLanguage?: string;
  };
  contentDetails: { duration: string };
  statistics: { viewCount?: string };
}

async function details(params: Record<string, string>): Promise<VideoWithLang[]> {
  const data = await youtube<{ items?: ApiVideo[] }>("videos", {
    part: "snippet,contentDetails,statistics",
    ...params,
  });
  return (data.items ?? []).map((v) => ({
    id: v.id,
    title: v.snippet.title,
    channel: v.snippet.channelTitle,
    thumbnail: (v.snippet.thumbnails.medium ?? v.snippet.thumbnails.high ?? v.snippet.thumbnails.default)?.url ?? "",
    duration: parseIsoDuration(v.contentDetails.duration),
    views: Number(v.statistics.viewCount ?? 0),
    publishedAt: v.snippet.publishedAt,
    audioLanguage: v.snippet.defaultAudioLanguage,
    metaLanguage: v.snippet.defaultLanguage,
  }));
}

async function youtube<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const query = new URLSearchParams({ ...params, key: config.youtube.apiKey });
  const res = await fetch(`${API}/${endpoint}?${query}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    // Google's error body never contains the key; keep only its message.
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(`YouTube API ${res.status}: ${body?.error?.message ?? res.statusText}`);
  }
  return res.json() as Promise<T>;
}

/** "PT1H2M3S" → 3723. Live streams report "P0D" → 0. */
export function parseIsoDuration(iso: string): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d = "0", h = "0", min = "0", s = "0"] = m;
  return +d * 86400 + +h * 3600 + +min * 60 + +s;
}
