import type { FramingStatus } from "$shared/framing";
import type { CustomSubtitleConfig } from "$shared/subtitle-styles";
import type { ViralMoment } from "$shared/transcript-analyzer";
import type { ClipMetadata, ClipPreset, ClipRequest, JobView, TrendingCategory, TrendingVideo, UploadStatus, VideoInfo, YoutubePrivacy } from "$shared/types";

export type CookieStatus = { saved: boolean; count?: number; updatedAt?: number; expiresAt?: number };

export type AiStatus =
  | { status: "pending" }
  | { status: "done"; moments: ViralMoment[]; provider: string; model: string; createdAt: number }
  | { status: "error"; error: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  // Session expired or revoked: reload lands on the sign-in screen.
  if (res.status === 401) location.reload();
  // Not always JSON: an older server build answers unknown routes with Hono's plain "404 Not Found",
  // a restart or the tunnel answers with an HTML error page.
  const text = await res.text();
  let body: { error?: string };
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(
      res.status === 404
        ? "The server does not have this feature yet (404). Restart or redeploy it with the latest build."
        : `Server unreachable or restarting (${res.status}). Try again in a moment.`
    );
  }
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const api = {
  videoInfo: (videoId: string) =>
    request<VideoInfo>(`/api/video-info?videoId=${encodeURIComponent(videoId)}`),

  transcript: (videoId: string, lang: string) =>
    request<{ srt: string | null; message?: string }>(
      `/api/viral-moments?videoId=${encodeURIComponent(videoId)}&lang=${encodeURIComponent(lang)}`
    ),

  features: () =>
    request<{ ai: boolean; trending: boolean; autoFrame: boolean; youtubeUpload: boolean; build?: string }>("/api/features"),

  trending: (category: TrendingCategory) =>
    request<{ videos: TrendingVideo[]; region: string; fetchedAt: number }>(`/api/trending?category=${category}`),

  aiMoments: (body: { videoId: string; lang: string; preferShort: boolean; fresh?: boolean }) =>
    request<AiStatus>("/api/ai-moments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  framing: (body: { videoId: string; startTime: number; endTime: number }) =>
    request<FramingStatus>("/api/framing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  subtitleStyle: () => request<{ config: CustomSubtitleConfig | null }>("/api/subtitle-style"),

  saveSubtitleStyle: (config: CustomSubtitleConfig) =>
    request<{ config: CustomSubtitleConfig }>("/api/subtitle-style", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config }),
    }),

  cookies: () => request<CookieStatus>("/api/settings/cookies"),

  saveCookies: (text: string) =>
    request<CookieStatus>("/api/settings/cookies", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }),

  deleteCookies: () => request<CookieStatus>("/api/settings/cookies", { method: "DELETE" }),

  presets: () => request<{ presets: ClipPreset[] }>("/api/presets"),

  savePreset: (preset: ClipPreset) =>
    request<{ presets: ClipPreset[] }>("/api/presets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(preset),
    }),

  deletePreset: (name: string) =>
    request<{ presets: ClipPreset[] }>(`/api/presets?name=${encodeURIComponent(name)}`, { method: "DELETE" }),

  /** One-shot job read. null only on a real 404 (expired); throws on anything else (server down, 5xx). */
  job: async (id: string): Promise<JobView | null> => {
    const res = await fetch(`/api/job?id=${encodeURIComponent(id)}`);
    if (res.status === 401) location.reload();
    if (res.status === 404 && res.headers.get("content-type")?.includes("json")) return null;
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
  },

  youtube: () => request<{ connected: boolean }>("/api/youtube"),

  disconnectYoutube: () => request<{ connected: boolean }>("/api/youtube/disconnect", { method: "POST" }),

  /** AI title/description/tags for a finished clip. */
  /** Cached per clip on the server; `fresh` asks the AI again (costs tokens). */
  clipMetadata: (jobId: string, fresh = false) =>
    request<ClipMetadata & { cached: boolean }>("/api/clip-metadata", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId, fresh }),
    }),

  thumbnailText: (jobId: string, fresh = false) =>
    request<{ texts: string[]; cached: boolean }>("/api/thumbnail-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId, fresh }),
    }),

  clipFrames: (jobId: string) =>
    request<{ frames: { t: number; url: string }[] }>(`/api/clip-frames?jobId=${encodeURIComponent(jobId)}`),

  uploadToYoutube: (body: { jobId: string; title: string; description: string; tags: string[]; privacy: YoutubePrivacy }) =>
    request<UploadStatus>("/api/youtube/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  /** null when the server knows no upload for this clip (never started, or lost in a restart). */
  uploadStatus: async (jobId: string): Promise<UploadStatus | null> => {
    const res = await fetch(`/api/youtube/upload?jobId=${encodeURIComponent(jobId)}`);
    if (res.status === 401) location.reload();
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.json();
  },

  createClip: (req: ClipRequest & { push?: PushSubscriptionJSON }) =>
    request<{ jobId: string }>("/api/clip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    }),
};
