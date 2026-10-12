import { expect, test } from "bun:test";
import { cropX, planCrop, type FaceScan } from "./autoframe";

const scan = (cuts: number[], samples: FaceScan["samples"]): FaceScan => ({ width: 1920, height: 1080, frames: 300, cuts, samples });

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
  expect(shots).toEqual([{ start: 0, center: 0.31 }, { start: 100, center: 0.72 }]);
});

test("planCrop prefers the bigger, persistent face and ignores tiny background faces", () => {
  const shots = planCrop(
    scan([], [
      { n: 0, faces: [[0.2, 0.15, 0.9], [0.8, 0.05, 0.9], [0.5, 0.01, 0.9]] },
      { n: 12, faces: [[0.21, 0.15, 0.9], [0.8, 0.05, 0.9], [0.5, 0.01, 0.9]] },
    ]),
    0.5
  );
  expect(shots).toEqual([{ start: 0, center: 0.21 }]);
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
  expect(shots).toEqual([{ start: 0, center: 0.3 }, { start: 100, center: 0.6 }]);
});

test("planCrop merges neighbouring shots with nearly the same position", () => {
  const shots = planCrop(
    scan([50], [
      { n: 0, faces: [[0.4, 0.1, 0.9]] },
      { n: 50, faces: [[0.41, 0.1, 0.9]] },
    ]),
    0.5
  );
  expect(shots).toEqual([{ start: 0, center: 0.4 }]);
});

test("cropX builds a flat per-frame expression clamped to the frame", () => {
  expect(cropX([{ start: 0, center: 0.5 }])).toBe("clip(iw*(0.5)-ow/2,0,iw-ow)");
  expect(cropX([{ start: 0, center: 0.3 }, { start: 100, center: 0.7 }, { start: 250, center: 0.5 }])).toBe(
    "clip(iw*(0.3+0.4*gte(n,100)+-0.2*gte(n,250))-ow/2,0,iw-ow)"
  );
});
