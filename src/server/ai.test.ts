import { expect, test } from "bun:test";
import { compactTranscript, parseJson, stripCjk, toMoments } from "./ai";

test("parseJson strips <think> blocks, fences and prose", () => {
  const reply = `<think>looking for {hooks}...</think>
Here you go:
\`\`\`json
{"moments":[{"start":"1:05","end":"1:40","title":"Hook","reason":"Funny","score":"88"}]}
\`\`\``;
  const parsed = parseJson(reply);
  expect(parsed.moments[0]).toEqual({ start: "1:05", end: "1:40", title: "Hook", reason: "Funny", score: 88 });
});

test("parseJson rejects replies without JSON", () => {
  expect(() => parseJson("<think>{}</think> sorry, no idea")).toThrow("no JSON");
});

test("toMoments clamps clip length and video duration, keeping the start", () => {
  const moments = toMoments(
    {
      moments: [
        { start: "0:10", end: "0:12", title: "too short", reason: "", score: 70 },
        { start: "1:00", end: "5:00", title: "too long", reason: "", score: 70 },
        { start: "1:10:00", end: "1:10:40", title: "past end", reason: "", score: 70 },
      ],
    },
    4210,
    15,
    60
  );
  expect(moments.map((m) => [m.startTime, m.endTime])).toEqual([
    [10, 25],
    [60, 120],
    [4200, 4210],
  ]);
  expect(moments[0].tags).toEqual(["ai"]);
});

test("compactTranscript: ~20s chunks, drops fillers/caption noise/repeats, keeps laughter", () => {
  const cue = (i: number, t: number, text: string) =>
    `${i}\n00:00:${String(t).padStart(2, "0")},000 --> 00:00:${String(t + 4).padStart(2, "0")},000\n${text}`;
  const srt = [
    cue(1, 0, "Ee jadi intinya intinya [mendengus] gitu"),
    cue(2, 8, "eh apa namanya, kreatif itu [tertawa]"),
    cue(3, 16, "hmm kan penting"),
    cue(4, 22, "ya emang"),
  ].join("\n\n");
  const { text, duration } = compactTranscript(srt);
  expect(text).toBe("[0:00] jadi intinya gitu kreatif itu [tertawa] kan penting\n[0:22] ya emang");
  expect(duration).toBe(26);
});

test("stripCjk removes stray Chinese from Indonesian text", () => {
  expect(stripCjk("Kontroversial:不要 cuma kejar viral")).toBe("Kontroversial: cuma kejar viral");
  expect(stripCjk("Duolingo vs Totok俏: Coopetition")).toBe("Duolingo vs Totok: Coopetition");
});
