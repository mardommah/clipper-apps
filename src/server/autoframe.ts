import { access } from "node:fs/promises";
import { config } from "./config";
import { run } from "./run";

/** Output of scripts/face_detect.py. Face = [centerX, width, score], both fractions of frame width. */
export interface FaceScan {
  width: number;
  height: number;
  frames: number;
  cuts: number[];
  samples: { n: number; faces: [number, number, number][] }[];
}

/** From frame `start` until the next shot, the crop is centred on `center` (fraction of frame width). */
export interface CropShot {
  start: number;
  center: number;
}

const MIN_FACE_WIDTH = 0.025; // smaller = background crowd, audience, thumbnails on screen
const SAME_FACE = 0.08; // centres this close (fraction of width) count as the same person
const MIN_PRESENCE = 0.3; // face must show up in this share of a shot's samples
const MERGE = 0.02; // neighbouring shots closer than this keep one position (no tiny jumps)

/**
 * One crop position per shot (hard cut to hard cut), like a camera operator who reframes on cuts
 * and holds still in between. The most prominent persistent face wins; a shot without one uses
 * `fallback` (the manual position).
 */
export function planCrop(scan: FaceScan, fallback: number): CropShot[] {
  const starts = [0, ...scan.cuts.filter((n) => n > 0)];
  const shots: CropShot[] = [];
  starts.forEach((start, i) => {
    const end = starts[i + 1] ?? Infinity;
    const center = shotCenter(scan.samples.filter((s) => s.n >= start && s.n < end)) ?? fallback;
    const prev = shots.at(-1);
    if (!prev || Math.abs(prev.center - center) > MERGE) shots.push({ start, center });
  });
  return shots;
}

function shotCenter(samples: FaceScan["samples"]): number | null {
  const faces = samples.flatMap((s, sample) =>
    s.faces.filter(([, w]) => w >= MIN_FACE_WIDTH).map(([x, w]) => ({ x, w, sample }))
  );
  let best: typeof faces = [];
  let bestWeight = 0;
  for (const anchor of faces) {
    const group = faces.filter((f) => Math.abs(f.x - anchor.x) <= SAME_FACE);
    const weight = group.reduce((sum, f) => sum + f.w, 0); // bigger and more frequent wins
    if (weight > bestWeight) [best, bestWeight] = [group, weight];
  }
  const presence = new Set(best.map((f) => f.sample)).size / samples.length;
  if (best.length === 0 || presence < MIN_PRESENCE) return null;
  const xs = best.map((f) => f.x).sort((a, b) => a - b);
  return xs[Math.floor(xs.length / 2)];
}

/**
 * ffmpeg crop `x` for a 9:16 window. Evaluated per frame; `n` is the frame number the scan used.
 * Commas are fine: the caller wraps the expression in single quotes.
 */
export function cropX(shots: CropShot[]): string {
  const [first, ...rest] = shots;
  const center = rest.reduce(
    (expr, shot, i) => `${expr}+${round(shot.center - (i === 0 ? first : rest[i - 1]).center)}*gte(n,${shot.start})`,
    round(first.center)
  );
  return `clip(iw*(${center})-ow/2,0,iw-ow)`;
}

const round = (v: number) => String(Math.round(v * 10_000) / 10_000);

let available: Promise<boolean> | undefined;

/** Auto-framing needs the script, the YuNet model and a Python with OpenCV. Checked once. */
export function autoFrameAvailable(): Promise<boolean> {
  available ??= (async () => {
    try {
      await access(config.autoFrame.script);
      await access(config.autoFrame.model);
      await run([config.autoFrame.python, "-I", "-c", "import cv2; cv2.FaceDetectorYN"], { timeoutMs: 20_000 });
      return true;
    } catch (err) {
      console.warn(`[autoframe] off: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  })();
  return available;
}

export async function scanFaces(video: string, timeoutMs: number): Promise<FaceScan> {
  const out = await run(
    [config.autoFrame.python, "-I", config.autoFrame.script, config.autoFrame.model, video, "2"],
    { timeoutMs }
  );
  const scan = JSON.parse(out) as FaceScan;
  if (!Array.isArray(scan.cuts) || !Array.isArray(scan.samples)) throw new Error("unexpected face_detect output");
  return scan;
}
