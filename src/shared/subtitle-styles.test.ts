import { expect, test } from "bun:test";
import { DEFAULT_CUSTOM_CONFIG, customSubtitleFontSize, srtToAss, subtitlePreviewLayout } from "./subtitle-styles";
import { clipRequest } from "../server/schema";

const srt = "1\n00:00:01,000 --> 00:00:03,000\nHello world\n";

test("subtitle preview layout follows ASS output format and alignment", () => {
  expect(subtitlePreviewLayout("classic", false).bottomPercent).toBeCloseTo(40 / 1080 * 100);
  expect(subtitlePreviewLayout("classic", true).bottomPercent).toBeCloseTo(80 / 1920 * 100);
  expect(subtitlePreviewLayout("popup", false).position).toBe("center");
  expect(subtitlePreviewLayout("custom", true, { ...DEFAULT_CUSTOM_CONFIG, position: "center" }).position).toBe("center");
});

test("exported caption case matches selected preview style", () => {
  expect(srtToAss(srt, "classic", false)).toContain("Hello world");
  expect(srtToAss(srt, "karaoke", false)).toContain("HELLO WORLD");
  expect(srtToAss(srt, "popup", false)).toContain("HELLO WORLD");
  expect(srtToAss(srt, "custom", false, { ...DEFAULT_CUSTOM_CONFIG, textTransform: "uppercase" })).toContain("HELLO WORLD");
});

test("custom font size reaches preview and ASS export; old presets remain valid", () => {
  const custom = { ...DEFAULT_CUSTOM_CONFIG, fontSize: 37 };
  expect(customSubtitleFontSize(custom, false)).toBe(37);
  expect(customSubtitleFontSize(custom, true)).toBe(37);
  expect(srtToAss(srt, "custom", false, custom)).toContain("Style: Default,Arial,37,");
  expect(subtitlePreviewLayout("custom", false, custom).fontSize).toContain(String(37 / 1080 * 100));

  const request = { videoId: "abcdefghijk", startTime: 0, endTime: 10, subtitleStyle: "custom", customSubtitleConfig: custom };
  expect(clipRequest.safeParse(request).success).toBe(true);
  expect(clipRequest.safeParse({ ...request, customSubtitleConfig: DEFAULT_CUSTOM_CONFIG }).success).toBe(true);
  expect(clipRequest.safeParse({ ...request, customSubtitleConfig: { ...custom, fontSize: 81 } }).success).toBe(false);
});
