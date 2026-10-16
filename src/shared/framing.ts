// Shorts auto-framing plan: pure, shared so the editor preview runs the same plan the render uses.
/** Output of scripts/face_detect.py. Face = [centerX, width, score], both fractions of frame width. */
export interface FaceScan {
  width: number;
  height: number;
  frames: number;
  /** Converts frame `n` to clip time (n / fps seconds after startTime). */
  fps: number;
  cuts: number[];
  samples: { n: number; faces: [number, number, number][] }[];
}

/** POST /api/framing ("Preview framing"): background download + face scan, polled. */
export type FramingStatus =
  | { status: "pending" }
  | { status: "done"; scan: FaceScan }
  | { status: "error"; error: string };

/**
 * Camera path for the crop centre (fraction of frame width): piecewise linear in frame number `n`.
 * Two keys on the same `n` = hard jump (scene cut); otherwise the crop pans linearly between keys.
 */
export interface CropKey {
  n: number;
  center: number;
}

const MIN_FACE_WIDTH = 0.025; // smaller = background crowd, audience, thumbnails on screen
const MAX_STEP = 0.12; // a face moves at most this far (fraction of width) between samples (0.5 s)
const MIN_PRESENCE = 0.3; // subject must show up in this share of a shot's samples
// The camera holds while the subject stays this close to the crop centre, then pans to it. Keeps
// head nods and detector jitter from shaking the crop; the 9:16 window is ~0.32 of the width, so
// 0.025 = the face at most ~8% of the crop off centre. 0.04 left faces visibly off centre.
const DEADZONE = 0.025;
// A cut reframes anyway, so jump straight onto the face; only skip jumps too small to notice.
const CUT_SNAP = 0.005;

/**
 * Like a camera operator: pick the most prominent person per shot (hard cut to hard cut), follow
 * them as they move with a short pan when they leave the deadzone, and jump on cuts. A shot without
 * a steady face uses `fallback` (the manual position).
 */
export function planCrop(scan: FaceScan, fallback: number): CropKey[] {
  const starts = [0, ...scan.cuts.filter((n) => n > 0)];
  const keys: CropKey[] = [];
  let camera = fallback;
  const key = (n: number, center: number) => {
    const last = keys.at(-1);
    if (!last || last.n !== n || last.center !== center) keys.push({ n, center });
  };

  starts.forEach((start, i) => {
    const end = starts[i + 1] ?? Infinity;
    const path = subjectPath(scan.samples.filter((s) => s.n >= start && s.n < end)) ?? [{ n: start, x: fallback }];
    if (keys.length === 0) key(0, (camera = path[0].x));
    else if (Math.abs(path[0].x - camera) > CUT_SNAP) {
      key(start, camera); // hold until the cut, then jump
      key(start, (camera = path[0].x));
    }
    let prevN = start;
    for (const { n, x } of path.slice(1)) {
      if (Math.abs(x - camera) > DEADZONE) {
        key(prevN, camera); // hold until the previous sample, then pan over one sample interval
        key(n, (camera = x));
      }
      prevN = n;
    }
  });
  return keys;
}

type Point = { n: number; x: number; sample: number };

/**
 * Follows faces from sample to sample (nearest face within MAX_STEP), so a person who walks or
 * leans stays one track. The heaviest track (bigger and more frequent) is the subject.
 */
function subjectPath(samples: FaceScan["samples"]): { n: number; x: number }[] | null {
  const tracks: { points: Point[]; weight: number }[] = [];
  samples.forEach((s, sample) => {
    const taken = new Set<(typeof tracks)[number]>();
    const faces = s.faces.filter(([, w]) => w >= MIN_FACE_WIDTH).sort((a, b) => b[1] - a[1]);
    for (const [x, w] of faces) {
      let track: (typeof tracks)[number] | undefined;
      let bestDistance = Infinity;
      for (const t of tracks) {
        const last = t.points.at(-1)!;
        const distance = Math.abs(last.x - x);
        // A missed detection or two widens the reach a little, not without limit (other people).
        if (!taken.has(t) && distance <= MAX_STEP * Math.min(2, sample - last.sample) && distance < bestDistance)
          [track, bestDistance] = [t, distance];
      }
      if (!track) tracks.push((track = { points: [], weight: 0 }));
      track.points.push({ n: s.n, x, sample });
      track.weight += w;
      taken.add(track);
    }
  });
  const subject = tracks.reduce<(typeof tracks)[number] | undefined>((a, b) => (b.weight > (a?.weight ?? 0) ? b : a), undefined);
  if (!subject || subject.points.length / samples.length < MIN_PRESENCE) return null;
  // Median of 3 drops single-sample detector glitches before they can trigger a pan.
  const pts = subject.points;
  return pts.map((p, i) => ({
    n: p.n,
    x: i === 0 || i === pts.length - 1 ? p.x : [pts[i - 1].x, p.x, pts[i + 1].x].sort((a, b) => a - b)[1],
  }));
}

/** Crop centre at frame `n` on the camera path (same maths as cropX() in server/autoframe.ts). */
export function centerAt(keys: CropKey[], n: number): number {
  let center = keys[0].center;
  for (let i = 1; i < keys.length; i++) {
    const [a, b] = [keys[i - 1], keys[i]];
    if (n < a.n) break;
    center = b.n === a.n || n >= b.n ? b.center : a.center + ((b.center - a.center) * (n - a.n)) / (b.n - a.n);
  }
  return center;
}
