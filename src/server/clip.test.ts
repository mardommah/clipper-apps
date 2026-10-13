import { expect, test } from "bun:test";
import { ffmpegArgs, shiftSrt } from "./clip";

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
  expect(args).not.toContain("-vf");
  expect(args).not.toContain("-af");
  expect(args).toContain("libx264");
});

test("ffmpegArgs speeds up video after crop and subtitles, audio with atempo", () => {
  const args = ffmpegArgs({ ...base, format: "shorts", speed: 1.5 }, "clip(iw*(0.5)-ow/2,0,iw-ow)", true);
  expect(args[args.indexOf("-vf") + 1]).toBe("crop=ih*9/16:ih:'clip(iw*(0.5)-ow/2,0,iw-ow)':0,scale=720:1280,ass=subs.ass,setpts=PTS/1.5");
  expect(args[args.indexOf("-af") + 1]).toBe("atempo=1.5");
  expect(args).toContain("-fpsmax");
});
