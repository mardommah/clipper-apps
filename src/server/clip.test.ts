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

test("ffmpegArgs serves the download as is when nothing changes", () => {
  expect(ffmpegArgs(base, null, false)).toBeNull();
  expect(ffmpegArgs({ ...base, speed: 1 }, null, false)).toBeNull();
});

test("ffmpegArgs speeds up video after crop and subtitles, audio with atempo", () => {
  const args = ffmpegArgs({ ...base, format: "shorts", speed: 1.5 }, "clip(iw*(0.5)-ow/2,0,iw-ow)", true)!;
  expect(args[args.indexOf("-vf") + 1]).toBe("crop=ih*9/16:ih:'clip(iw*(0.5)-ow/2,0,iw-ow)':0,scale=1080:1920,ass=subs.ass,setpts=PTS/1.5");
  expect(args[args.indexOf("-af") + 1]).toBe("atempo=1.5");
  expect(args).toContain("-fpsmax");
});
