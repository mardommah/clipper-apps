#!/usr/bin/env python3
"""Face samples + scene cuts for shorts auto-framing. Called by src/server/autoframe.ts.

Usage: face_detect.py <yunet.onnx> <video> [samples_per_second]
Prints JSON to stdout:
  {"width": W, "height": H, "frames": N, "fps": F, "cuts": [frame, ...],
   "samples": [{"n": frame, "faces": [[center_x, width, score], ...]}, ...]}
center_x and width are fractions of the frame width. Frame numbers match ffmpeg's `n`.
Picking the crop happens in TypeScript (planCrop), where it is unit tested.
"""
import json
import sys
import time

import cv2

DETECT_WIDTH = 640  # YuNet input; faces in a podcast shot stay well above its 10px minimum
CUT_SIZE = (64, 36)  # thumbnail compared frame to frame for hard cuts
CUT_THRESHOLD = 30.0  # mean absolute difference, 0..255
MIN_SCORE = 0.6


def main() -> None:
    model, path = sys.argv[1], sys.argv[2]
    rate = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
    started = time.monotonic()

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        sys.exit(f"cannot open {path}")
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    detect_height = max(1, round(height * DETECT_WIDTH / width))
    detector = cv2.FaceDetectorYN.create(model, "", (DETECT_WIDTH, detect_height), MIN_SCORE, 0.3, 50)
    step = max(1, round(fps / rate))

    cuts: list[int] = []
    samples: list[dict] = []
    prev = None
    n = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        # Every frame is decoded anyway (inter-frame codec), so cut detection is nearly free.
        thumb = cv2.cvtColor(cv2.resize(frame, CUT_SIZE, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        detect = n % step == 0
        if prev is not None and float(cv2.absdiff(thumb, prev).mean()) > CUT_THRESHOLD:
            cuts.append(n)
            detect = True  # first frame of a new shot always gets a sample
        prev = thumb

        if detect:
            _, found = detector.detect(cv2.resize(frame, (DETECT_WIDTH, detect_height), interpolation=cv2.INTER_AREA))
            faces = [] if found is None else [
                [round(float(f[0] + f[2] / 2) / DETECT_WIDTH, 4), round(float(f[2]) / DETECT_WIDTH, 4), round(float(f[14]), 3)]
                for f in found
            ]
            samples.append({"n": n, "faces": faces})
        n += 1

    json.dump({"width": width, "height": height, "frames": n, "fps": fps, "cuts": cuts, "samples": samples}, sys.stdout)
    print(f"face_detect: {n} frames, {len(samples)} samples, {len(cuts)} cuts, {time.monotonic() - started:.1f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
