import { expect, test } from "bun:test";
import { shiftSrt } from "./clip";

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
