import type { Banner } from "./banner";
import type { TextLayer } from "./overlay";
import type { CustomSubtitleConfig, SubtitleStyle, WordAnimation, WordPosition } from "./subtitle-styles";

export type ClipFormat = "landscape" | "shorts";

/** Output speeds. Same steps the YouTube player offers, so the preview can play at that speed too. */
export const CLIP_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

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
  /** Seconds; positive shows subtitles later, negative earlier. Optional for older queued jobs. */
  subtitleDelay?: number;
  /** One of CLIP_SPEEDS; video and audio together. Optional for older queued jobs. */
  speed?: number;
  subtitleStyle: SubtitleStyle;
  customSubtitleConfig?: CustomSubtitleConfig;
  /** Word-by-word reveal. Optional for older queued jobs. */
  wordAnimation?: WordAnimation;
  /** Where word-by-word captions sit. Optional for older queued jobs (= center). */
  wordPosition?: WordPosition;
  /** Text layers burned over the clip (source credit, headline, extra text). */
  texts?: TextLayer[];
  /** Before text layers: jobs queued on that build still carry this (see legacyTexts). */
  overlay?: { source?: string; headline?: string };
  /** Shorts only: gradient background with the video in a box of this ratio. Absent = video fills the frame. */
  banner?: Banner;
}

/**
 * Saved clip settings ("preset"), per account: everything that is a style choice rather than
 * about one video. Range, crop position, subtitle delay and headline stay per video.
 */
export interface ClipPreset {
  name: string;
  format: ClipFormat;
  autoFrame: boolean;
  speed: number;
  /** Turn subtitles on (first available language) when applied. */
  subtitles: boolean;
  subtitleStyle: SubtitleStyle;
  customSubtitleConfig: CustomSubtitleConfig;
  wordAnimation: WordAnimation;
  wordPosition: WordPosition;
  /** Shorts banner layout, null = video fills the frame. */
  banner: Banner | null;
  /** Text layers as a template: source/headline text is refilled per video, extra text is kept. */
  texts?: TextLayer[];
  /** Presets saved before text layers: show the source credit or not. */
  source?: boolean;
}

export const MAX_PRESETS = 20;

export type JobStatus = "queued" | "processing" | "done" | "error";

export interface JobView {
  id: string;
  status: JobStatus;
  progress: string;
  error?: string;
  /** Filename under /clips/ once status is "done". */
  outputPath?: string;
  /** Things that did not go as asked but did not fail the clip (e.g. follow faces fell back). */
  warnings?: string[];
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
  /** Channel handle ("@curhatbang"), else channel name; for the source credit. */
  channel: string;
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

/** Title, description and tags for posting a clip (AI suggested, user edited). */
export interface ClipMetadata {
  title: string;
  description: string;
  tags: string[];
}

export type YoutubePrivacy = "private" | "unlisted" | "public";

/** Upload of a finished clip to the user's YouTube channel. */
export type UploadStatus =
  | { status: "pending"; progress: string }
  | { status: "done"; videoId: string }
  | { status: "error"; error: string };
