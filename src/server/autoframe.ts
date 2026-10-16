import { access } from "node:fs/promises";
import { config } from "./config";
import { run } from "./run";
import type { CropKey, FaceScan } from "$shared/framing";

/**
 * ffmpeg crop `x` for a 9:16 window. Evaluated per frame; `n` is the frame number the scan used.
 * One flat expression: a jump is `d*gte(n,s)`, a pan `d*(clip(n,a,b)-a)/(b-a)`.
 * Commas are fine: the caller wraps the expression in single quotes.
 */
export function cropX(keys: CropKey[]): string {
  let center = round(keys[0].center);
  keys.slice(1).forEach((b, i) => {
    const a = keys[i];
    const d = round(b.center - a.center);
    if (b.center === a.center) return;
    center += b.n === a.n ? `+${d}*gte(n,${b.n})` : `+${d}*(clip(n,${a.n},${b.n})-${a.n})/${b.n - a.n}`;
  });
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
