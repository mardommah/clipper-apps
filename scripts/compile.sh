#!/bin/sh
# Page + single-file server binary with one shared build ID (see src/shared/build.ts).
set -eu
BUILD_ID="$(git rev-parse --short HEAD 2>/dev/null || echo nogit)-$(date +%Y%m%d%H%M%S)"
export BUILD_ID
bunx vite build
# --target=bun-linux-x64-baseline: the i3-2120 has no AVX2.
bun build --compile --target=bun-linux-x64-baseline --minify --define "__BUILD_ID__=\"$BUILD_ID\"" src/server/index.ts --outfile dist/clipper
echo "build $BUILD_ID: restart the clipper service so the binary and the page match"
