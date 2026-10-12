import type { CustomSubtitleConfig, SubtitleStyle } from "./subtitle-styles";

export type ClipFormat = "landscape" | "shorts";

export interface ClipRequest {
  videoId: string;
  startTime: number;
  endTime: number;
  format: ClipFormat;
  /** Shorts: crop centre as a fraction of frame width (0.5 = middle). Fallback when auto-framing finds no face. */
  cropX?: number;
  /** Shorts: follow faces per shot. Optional so jobs queued before this field still parse. */
  autoFrame?: boolean;
  subtitleLang: string;
  subtitleStyle: SubtitleStyle;
  customSubtitleConfig?: CustomSubtitleConfig;
}

export type JobStatus = "queued" | "processing" | "done" | "error";

export interface JobView {
  id: string;
  status: JobStatus;
  progress: string;
  error?: string;
  /** Filename under /clips/ once status is "done". */
  outputPath?: string;
}

export interface Chapter {
  title: string;
  startTime: number;
  endTime: number;
}

/** One point of YouTube's "Most replayed" graph; value is normalised 0..1. */
export interface HeatmapPoint {
  startTime: number;
  endTime: number;
  value: number;
}

export interface VideoInfo {
  title: string;
  duration: number;
  chapters: Chapter[];
  hasSubtitles: boolean;
  subtitleLanguages: string[];
  /** Languages whose SRT is cached server-side (ready for viral analysis). */
  downloadedSubtitles: string[];
  /** Empty when YouTube has no replay data (videos without enough views). */
  heatmap: HeatmapPoint[];
}

export interface TrendingVideo {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  /** Seconds; 0 for live streams. */
  duration: number;
  views: number;
  publishedAt: string;
}

/** Home page tabs. Podcasts come from search (the popularity chart has no podcast category). */
export const TRENDING_CATEGORIES = {
  podcast: { label: "Podcast · this week" },
  "podcast-month": { label: "Podcast · this month" },
  all: { label: "All trending" },
} as const;

export type TrendingCategory = keyof typeof TRENDING_CATEGORIES;

/** Signed-in Google account. `null` from /api/auth/me means auth is off (AUTH=off). */
export interface SessionUser {
  email: string;
  name: string;
  picture: string | null;
}
