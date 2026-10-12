import type { CustomSubtitleConfig } from "$shared/subtitle-styles";
import type { ViralMoment } from "$shared/transcript-analyzer";
import type { ClipRequest, JobView, TrendingCategory, TrendingVideo, VideoInfo } from "$shared/types";

export type AiStatus =
  | { status: "pending" }
  | { status: "done"; moments: ViralMoment[]; provider: string; model: string; createdAt: number }
  | { status: "error"; error: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  // Session expired or revoked: reload lands on the sign-in screen.
  if (res.status === 401) location.reload();
  const body = await res.json();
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

  features: () => request<{ ai: boolean; trending: boolean; autoFrame: boolean }>("/api/features"),

  trending: (category: TrendingCategory) =>
    request<{ videos: TrendingVideo[]; region: string; fetchedAt: number }>(`/api/trending?category=${category}`),

  aiMoments: (body: { videoId: string; lang: string; preferShort: boolean; fresh?: boolean }) =>
    request<AiStatus>("/api/ai-moments", {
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

  /** One-shot job read. null only on a real 404 (expired); throws on anything else (server down, 5xx). */
  job: async (id: string): Promise<JobView | null> => {
    const res = await fetch(`/api/job?id=${encodeURIComponent(id)}`);
    if (res.status === 401) location.reload();
    if (res.status === 404 && res.headers.get("content-type")?.includes("json")) return null;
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
