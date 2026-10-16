import { expect, test } from "bun:test";
import { DEFAULT_CUSTOM_CONFIG, customSubtitleFontSize, endAtNextStart, srtToAss, wordTimings, subtitlePreviewLayout } from "./subtitle-styles";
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
  expect(subtitlePreviewLayout("custom", false, custom).fontSize).toContain(String(37 * (64 / 71.6) / 1080 * 100));

  const request = { videoId: "abcdefghijk", startTime: 0, endTime: 10, subtitleStyle: "custom", customSubtitleConfig: custom };
  expect(clipRequest.safeParse(request).success).toBe(true);
  expect(clipRequest.safeParse({ ...request, customSubtitleConfig: DEFAULT_CUSTOM_CONFIG }).success).toBe(true);
  expect(clipRequest.safeParse({ ...request, customSubtitleConfig: { ...custom, fontSize: 81 } }).success).toBe(false);
});

test("background colour becomes a libass box (BorderStyle=3 paints OutlineColour, padded by Outline)", () => {
  const style = (ass: string) => ass.split("\n").find((l) => l.startsWith("Style:"))!.split(",");
  // "Style: Default"(0), Fontname, Fontsize, Primary, Secondary, OutlineColour(5), BackColour(6), ..., BorderStyle(15), Outline(16), Shadow(17)
  const boxed = style(srtToAss(srt, "custom", true, { ...DEFAULT_CUSTOM_CONFIG, fontSize: 40, backgroundColor: "#0000ff" }));
  expect([boxed[5], boxed[15], boxed[16], boxed[17]]).toEqual(["&H80FF0000", "3", "12", "0"]);
  expect(style(srtToAss(srt, "boxed", true))[15]).toBe("3");
  expect(Number(style(srtToAss(srt, "boxed", true))[16])).toBeGreaterThan(0);

  const outlined = style(srtToAss(srt, "custom", true, { ...DEFAULT_CUSTOM_CONFIG, outlineColor: "#ff0000", outlineSize: 3 }));
  expect([outlined[5], outlined[15], outlined[16]]).toEqual(["&H000000FF", "1", "3"]);
});

test("srtToAss strips ASS override tags from caption text", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,000\n{\\fs500\\p1}big {\\pos(0,0)}text } {\n";
  const dialogue = srtToAss(srt, "classic", false).split("\n").find((l) => l.startsWith("Dialogue:"));
  expect(dialogue).toEndWith(",,big text  ");
});

test("endAtNextStart ends rolling auto-caption cues where the next one starts", () => {
  const cues = [
    { startTime: 21.8, endTime: 29.119, text: "b" },
    { startTime: 18.8, endTime: 25.96, text: "a" },
    { startTime: 25.96, endTime: 30.279, text: "c" },
    { startTime: 25.96, endTime: 31, text: "c2" }, // same start: zero length, dropped
  ];
  expect(endAtNextStart(cues).map((c) => [c.text, c.startTime, c.endTime])).toEqual([
    ["a", 18.8, 21.8],
    ["b", 21.8, 25.96],
    ["c2", 25.96, 31],
  ]);
});

test("srtToAss writes non-overlapping dialogue with exact ASS times", () => {
  const srt = `1
00:00:18,800 --> 00:00:25,960
We're no strangers to

2
00:00:21,800 --> 01:01:01,456
love
`;
  const lines = srtToAss(srt, "classic", false).split("\n").filter((l) => l.startsWith("Dialogue:"));
  expect(lines).toEqual([
    "Dialogue: 0,0:00:18.80,0:00:21.80,Default,,0,0,0,,We're no strangers to",
    "Dialogue: 0,0:00:21.80,1:01:01.45,Default,,0,0,0,,love",
  ]);
});

test("wordTimings spreads a cue over its words by length", () => {
  expect(wordTimings("ab cd", 1000)).toEqual([{ text: "ab", at: 0 }, { text: " ", at: -1 }, { text: "cd", at: 500 }]);
});

test("one word: each word is its own event from its start to the next word, with a pop or fade", () => {
  const ass = srtToAss("1\n00:00:01,000 --> 00:00:03,000\nHello world\n", "karaoke", false, undefined, "pop");
  const lines = ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
  expect(lines).toHaveLength(2);
  expect(lines[0]).toStartWith("Dialogue: 0,0:00:01.00,0:00:02.00,");
  expect(lines[0]).toEndWith("\\fscx100\\fscy100)}HELLO");
  expect(lines[1]).toStartWith("Dialogue: 0,0:00:02.00,0:00:03.00,");
});

test("fade is one word at a time too; the old 'word' value still renders as pop", () => {
  const dialogues = (ass: string) => ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
  const fade = dialogues(srtToAss(srt, "classic", false, undefined, "fade"));
  expect(fade).toHaveLength(2);
  expect(fade[1]).toEndWith("{\\fad(150,0)}world");
  expect(dialogues(srtToAss(srt, "classic", false, undefined, "word"))).toEqual(dialogues(srtToAss(srt, "classic", false, undefined, "pop")));
  expect(dialogues(srtToAss(srt, "classic", false))).toEqual(["Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hello world"]);
});

test("word-by-word captions sit in the middle of the frame, in export and preview", () => {
  const style = (ass: string) => ass.split("\n").find((l) => l.startsWith("Style:"))!.split(",");
  // ..., Alignment(18), MarginL, MarginR, MarginV(21)
  const pop = style(srtToAss(srt, "classic", true, undefined, "pop"));
  expect([pop[18], pop[21]]).toEqual(["5", "0"]);
  expect(style(srtToAss(srt, "classic", true))[18]).toBe("2");
  expect(subtitlePreviewLayout("classic", true, undefined, "pop").position).toBe("center");
  expect(subtitlePreviewLayout("classic", true).position).toBe("bottom");
});

test("word-by-word position can be bottom: the style's margin, or the usual one for centred styles", () => {
  const style = (ass: string) => ass.split("\n").find((l) => l.startsWith("Style:"))!.split(",");
  const classic = style(srtToAss(srt, "classic", true, undefined, "pop", "bottom"));
  expect([classic[18], classic[21]]).toEqual(["2", "80"]);
  const popup = style(srtToAss(srt, "popup", true, undefined, "pop", "bottom"));
  expect([popup[18], popup[21]]).toEqual(["2", "80"]);
  expect(subtitlePreviewLayout("popup", true, undefined, "pop", "bottom").position).toBe("bottom");
});
