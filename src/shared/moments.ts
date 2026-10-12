/**
 * Combine the two clip-finding signals:
 *  - YouTube "Most replayed" heatmap (real viewer behaviour, only on popular videos)
 *  - transcript heuristics (transcript-analyzer.ts)
 * Replay peaks rank highest; transcript moments inside a replay peak get boosted.
 */
import type { HeatmapPoint } from "./types";
import { analyzeTranscript, parseSrt, type TranscriptLine, type ViralMoment } from "./transcript-analyzer";

export interface FindMomentsOptions {
  srt: string | null;
  heatmap: HeatmapPoint[];
  duration: number;
  preferShort: boolean;
  maxResults?: number;
}

export function findMoments({ srt, heatmap, duration, preferShort, maxResults = 8 }: FindMomentsOptions): ViralMoment[] {
  const lines = srt ? parseSrt(srt) : [];
  const replayed = findReplayedMoments(heatmap, duration, preferShort, lines);
  const transcript = srt ? analyzeTranscript(srt, { maxResults: maxResults * 2, minScore: 15, preferShort }) : [];

  // A transcript moment inside a replay peak carries both signals plus a real title,
  // so it replaces that bare peak entry.
  const covered = new Set<ViralMoment>();
  for (const m of transcript) {
    const peak = replayed.find((r) => overlapRatio(r, m) > 0.3);
    if (peak) {
      covered.add(peak);
      m.score = Math.min(100, Math.max(m.score + 15, peak.score));
      m.tags = ["replayed", ...m.tags];
    }
  }

  const picked: ViralMoment[] = [];
  const candidates = [...replayed.filter((r) => !covered.has(r)), ...transcript];
  for (const m of candidates.sort((a, b) => b.score - a.score)) {
    if (picked.length >= maxResults) break;
    if (!picked.some((p) => overlapRatio(p, m) > 0.5)) picked.push(m);
  }
  return picked;
}

/**
 * Peaks of the replay heatmap (YouTube gives ~100 points, value 0..1).
 * Each peak becomes a clip window that starts a bit before it, so the replayed
 * part lands with some lead-in context.
 */
export function findReplayedMoments(
  heatmap: HeatmapPoint[],
  duration: number,
  preferShort: boolean,
  lines: TranscriptLine[] = [],
  maxResults = 5
): ViralMoment[] {
  if (heatmap.length < 10 || duration <= 0) return [];
  const length = Math.min(preferShort ? 30 : 60, duration);

  // YouTube normalises to the global max, which is almost always 0:00 (everyone starts
  // there). Skip the opening points and re-normalise against the rest.
  const body = heatmap.slice(2);
  const max = Math.max(...body.map((p) => p.value));
  if (max <= 0) return [];
  const sorted = body.map((p) => p.value).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  const peaks = heatmap
    .map((p, i) => ({ ...p, i, rel: p.value / max }))
    .filter((p) => p.i >= 2)
    .filter((p) => p.value >= (heatmap[p.i - 1]?.value ?? 0) && p.value >= (heatmap[p.i + 1]?.value ?? 0))
    // Must stand out from the rest of the video, not just be a bump on a flat curve.
    .filter((p) => p.rel >= 0.6 && p.value >= median * 1.3)
    .sort((a, b) => b.value - a.value);

  const moments: ViralMoment[] = [];
  for (const peak of peaks) {
    if (moments.length >= maxResults) break;
    const center = (peak.startTime + peak.endTime) / 2;
    const startTime = Math.floor(Math.max(0, Math.min(center - length * 0.6, duration - length)));
    const endTime = Math.ceil(Math.min(duration, startTime + length));
    const window = { startTime, endTime };
    if (moments.some((m) => overlapRatio(m, window) > 0.5)) continue;

    const text = lines
      .filter((l) => l.endTime > startTime && l.startTime < endTime)
      .map((l) => l.text)
      .join(" ")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const atPeak = lines.find((l) => l.startTime <= center && l.endTime >= center)?.text.replace(/\[[^\]]*\]/g, "").trim();

    moments.push({
      startTime,
      endTime,
      score: Math.round(60 + 40 * peak.rel),
      title: atPeak ? `Most replayed: "${atPeak}"` : "Most replayed moment",
      tags: ["replayed"],
      preview: text.length > 80 ? `${text.slice(0, 80)}...` : text || "Viewers rewatch this part the most",
    });
  }
  return moments;
}

function overlapRatio(a: { startTime: number; endTime: number }, b: { startTime: number; endTime: number }): number {
  const overlap = Math.min(a.endTime, b.endTime) - Math.max(a.startTime, b.startTime);
  const shorter = Math.min(a.endTime - a.startTime, b.endTime - b.startTime);
  return shorter > 0 ? Math.max(0, overlap) / shorter : 0;
}
