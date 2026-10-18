import { expect, test } from "bun:test";
import { ffmpegArgs, frameEvery, shiftSrt } from "./clip";

const srt = `1
00:00:05,000 --> 00:00:08,000
before clip

2
00:00:09,500 --> 00:00:12,000
straddles start

3
00:01:00,999 --> 00:01:02,000
inside clip
`;

test("shiftSrt drops cues ending before offset, clamps straddling cues, renumbers", () => {
  expect(shiftSrt(srt, 10)).toBe(
    `1
00:00:00,000 --> 00:00:02,000
straddles start

2
00:00:50,999 --> 00:00:52,000
inside clip
`
  );
});

const base = { videoId: "dQw4w9WgXcQ", startTime: 0, endTime: 10, format: "landscape", subtitleLang: "none", subtitleStyle: "classic" } as const;

test("ffmpegArgs still re-encodes without filters (raw.mp4 pre-roll is hidden only by an edit list)", () => {
  const args = ffmpegArgs({ ...base, speed: 1 }, null, false);
  expect(args[args.indexOf("-filter_complex") + 1]).toBe("[0:v]split=2[clip][thumb];[clip]null[v];[thumb]fps=1/1,scale=1280:-2[t]");
  expect(args).not.toContain("-af");
  expect(args).toContain("libx264");
});

test("ffmpegArgs: crop before the split, subtitles + speed only on the clip branch, clean frames on the other", () => {
  const args = ffmpegArgs({ ...base, format: "shorts", speed: 1.5 }, "clip(iw*(0.5)-ow/2,0,iw-ow)", true);
  expect(args[args.indexOf("-filter_complex") + 1]).toBe(
    "[0:v]crop=ih*9/16:ih:'clip(iw*(0.5)-ow/2,0,iw-ow)':0,scale=720:1280,split=2[clip][thumb];[clip]ass=subs.ass,setpts=PTS/1.5[v];[thumb]fps=1/1[t]"
  );
  expect(args[args.indexOf("-af") + 1]).toBe("atempo=1.5");
  expect(args).toContain("-fpsmax");
  expect(args.slice(-1)).toEqual(["frames/%03d.jpg"]);
  expect(args.indexOf("out.mp4")).toBeLessThan(args.indexOf("[t]"));
});

test("frameEvery keeps a 10 minute clip at <= 120 frames", () => {
  expect(frameEvery({ ...base, endTime: 60 })).toBe(1);
  expect(frameEvery({ ...base, endTime: 600 })).toBe(5);
});

test("ffmpegArgs: source/headline overlay after subtitles, before speed, clip branch only", () => {
  const args = ffmpegArgs({ ...base, speed: 2 }, null, true, true);
  expect(args[args.indexOf("-filter_complex") + 1]).toBe(
    "[0:v]split=2[clip][thumb];[clip]ass=subs.ass,ass=overlay.ass,setpts=PTS/2[v];[thumb]fps=1/1,scale=1280:-2[t]"
  );
});
