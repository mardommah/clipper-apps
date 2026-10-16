import { expect, test } from "bun:test";
import { centerAt, planCrop, type FaceScan } from "$shared/framing";
import { cropX } from "./autoframe";

const scan = (cuts: number[], samples: FaceScan["samples"]): FaceScan => ({ width: 1920, height: 1080, frames: 300, fps: 25, cuts, samples });

test("planCrop holds the median face position per shot and reframes on cuts", () => {
  const shots = planCrop(
    scan([100], [
      { n: 0, faces: [[0.3, 0.1, 0.9]] },
      { n: 50, faces: [[0.32, 0.1, 0.9]] },
      { n: 75, faces: [[0.31, 0.1, 0.9]] },
      { n: 100, faces: [[0.7, 0.1, 0.9]] },
      { n: 150, faces: [[0.72, 0.1, 0.9]] },
    ]),
    0.5
  );
  // Shot 1 drifts 0.02 (inside the deadzone): held. Shot 2 jumps at the cut.
  expect(shots).toEqual([{ n: 0, center: 0.3 }, { n: 100, center: 0.3 }, { n: 100, center: 0.7 }]);
});

test("planCrop prefers the bigger, persistent face and ignores tiny background faces", () => {
  const shots = planCrop(
    scan([], [
      { n: 0, faces: [[0.2, 0.15, 0.9], [0.8, 0.05, 0.9], [0.5, 0.01, 0.9]] },
      { n: 12, faces: [[0.21, 0.15, 0.9], [0.8, 0.05, 0.9], [0.5, 0.01, 0.9]] },
    ]),
    0.5
  );
  expect(shots).toEqual([{ n: 0, center: 0.2 }]);
});

test("planCrop falls back to the manual position when a shot has no steady face", () => {
  const shots = planCrop(
    scan([100], [
      { n: 0, faces: [[0.3, 0.1, 0.9]] },
      { n: 100, faces: [] },
      { n: 112, faces: [] },
      { n: 124, faces: [] },
      { n: 136, faces: [[0.9, 0.1, 0.9]] }, // one stray hit in four samples
    ]),
    0.6
  );
  expect(shots).toEqual([{ n: 0, center: 0.3 }, { n: 100, center: 0.3 }, { n: 100, center: 0.6 }]);
});

test("planCrop merges neighbouring shots with nearly the same position", () => {
  const shots = planCrop(
    scan([50], [
      { n: 0, faces: [[0.4, 0.1, 0.9]] },
      { n: 50, faces: [[0.403, 0.1, 0.9]] }, // below CUT_SNAP: not worth a jump
    ]),
    0.5
  );
  expect(shots).toEqual([{ n: 0, center: 0.4 }]);
});

test("planCrop follows a person moving inside one long shot (single camera)", () => {
  const keys = planCrop(
    scan([], [
      { n: 0, faces: [[0.3, 0.1, 0.9]] },
      { n: 12, faces: [[0.3, 0.1, 0.9]] },
      { n: 24, faces: [[0.4, 0.1, 0.9]] },
      { n: 36, faces: [[0.5, 0.1, 0.9]] },
      { n: 48, faces: [[0.6, 0.1, 0.9]] },
      { n: 60, faces: [[0.6, 0.1, 0.9]] },
    ]),
    0.5
  );
  // Before: one position for the whole shot (or the manual fallback). Now it pans after the person.
  expect(keys[0]).toEqual({ n: 0, center: 0.3 });
  expect(keys.at(-1)!.center).toBe(0.6);
  expect(keys.every((k, i) => i === 0 || k.n > keys[i - 1].n)).toBe(true); // pans, no jumps
});

test("planCrop ignores a one-sample detector glitch and keeps the subject over a passer-by", () => {
  const keys = planCrop(
    scan([], [
      { n: 0, faces: [[0.3, 0.12, 0.9]] },
      { n: 12, faces: [[0.3, 0.12, 0.9], [0.8, 0.06, 0.9]] },
      { n: 24, faces: [[0.42, 0.12, 0.9]] },
      { n: 36, faces: [[0.31, 0.12, 0.9]] },
      { n: 48, faces: [[0.3, 0.12, 0.9]] },
    ]),
    0.5
  );
  expect(keys).toEqual([{ n: 0, center: 0.3 }]);
});

test("cropX builds a flat per-frame expression clamped to the frame", () => {
  expect(cropX([{ n: 0, center: 0.5 }])).toBe("clip(iw*(0.5)-ow/2,0,iw-ow)");
  expect(cropX([{ n: 0, center: 0.3 }, { n: 100, center: 0.3 }, { n: 100, center: 0.7 }, { n: 250, center: 0.5 }])).toBe(
    "clip(iw*(0.3+0.4*gte(n,100)+-0.2*(clip(n,100,250)-100)/150)-ow/2,0,iw-ow)"
  );
});

test("centerAt matches the cropX path: hold, jump at a cut, linear pan", () => {
  const keys = [{ n: 0, center: 0.3 }, { n: 100, center: 0.3 }, { n: 100, center: 0.7 }, { n: 250, center: 0.5 }];
  expect(centerAt(keys, 50)).toBe(0.3);
  expect(centerAt(keys, 99)).toBe(0.3);
  expect(centerAt(keys, 100)).toBe(0.7);
  expect(centerAt(keys, 175)).toBeCloseTo(0.6);
  expect(centerAt(keys, 999)).toBe(0.5);
});
