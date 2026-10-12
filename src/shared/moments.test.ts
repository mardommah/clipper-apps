import { expect, test } from "bun:test";
import { findMoments, findReplayedMoments } from "./moments";
import type { HeatmapPoint } from "./types";

// 100 points over 200s: spike at 0:00 (as on every video), flat ~0.2, one real peak at ~120s.
const heatmap: HeatmapPoint[] = Array.from({ length: 100 }, (_, i) => ({
  startTime: i * 2,
  endTime: i * 2 + 2,
  value: i === 0 ? 1 : i === 60 ? 0.6 : i === 59 || i === 61 ? 0.4 : 0.2,
}));

test("replay peak ignores the 0:00 spike and leads in before the peak", () => {
  const [m, ...rest] = findReplayedMoments(heatmap, 200, true);
  expect(rest).toHaveLength(0);
  expect(m.tags).toEqual(["replayed"]);
  expect(m.startTime).toBeLessThan(120);
  expect(m.endTime).toBeGreaterThan(122);
  expect(m.endTime - m.startTime).toBe(30);
});

test("flat heatmap (no standout peak) yields nothing", () => {
  const flat = heatmap.map((p, i) => ({ ...p, value: i === 0 ? 1 : 0.2 }));
  expect(findReplayedMoments(flat, 200, true)).toEqual([]);
});

test("transcript moment inside a replay peak is boosted and tagged", () => {
  const srt = Array.from({ length: 20 }, (_, i) => {
    const t = 110 + i * 2;
    const fmt = (s: number) => `00:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")},000`;
    return `${i + 1}\n${fmt(t)} --> ${fmt(t + 2)}\nJadi intinya ini penting banget ya? [tertawa]`;
  }).join("\n\n");

  const moments = findMoments({ srt, heatmap, duration: 200, preferShort: true });
  expect(moments.length).toBeGreaterThan(0);
  expect(moments.some((m) => m.tags.includes("funny"))).toBe(true);
  expect(moments.every((m) => m.tags.includes("replayed"))).toBe(true);
});
