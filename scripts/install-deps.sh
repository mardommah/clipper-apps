#!/usr/bin/env bash
# Install what the server needs: ffmpeg (with libass), yt-dlp, deno (yt-dlp solves YouTube's
# JS challenges with it) and bun. Re-running updates yt-dlp and deno to the latest release.
#
# ffmpeg comes from apt. yt-dlp/deno/bun are official GitHub release binaries, checked against
# the SHA-256 sums published with each release, installed into ~/.local/bin (no sudo; the systemd
# unit already has that dir on PATH).
#
#   scripts/install-deps.sh              # base deps
#   scripts/install-deps.sh --autoframe  # also the OpenCV venv for shorts "Follow faces"
set -euo pipefail

BIN="$HOME/.local/bin"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$BIN"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

case "$(uname -m)" in
  x86_64) ytdlp_asset=yt-dlp_linux; deno_asset=deno-x86_64-unknown-linux-gnu.zip
          # Old CPUs (the i3-2120 has no AVX2) need bun's baseline build.
          if grep -qw avx2 /proc/cpuinfo; then bun_asset=bun-linux-x64.zip; else bun_asset=bun-linux-x64-baseline.zip; fi ;;
  aarch64) ytdlp_asset=yt-dlp_linux_aarch64; deno_asset=deno-aarch64-unknown-linux-gnu.zip; bun_asset=bun-linux-aarch64.zip ;;
  *) echo "unsupported CPU $(uname -m)"; exit 1 ;;
esac

# Download a release asset and verify it against the sums file of the same release.
fetch() { # url sums_url name
  curl -fsSL --retry 3 -o "$tmp/$3" "$1"
  curl -fsSL --retry 3 -o "$tmp/$3.sums" "$2"
  local want; want="$(grep -E "[ *]$3\$|^[0-9a-f]{64}\$" "$tmp/$3.sums" | head -1 | cut -c1-64)"
  local got; got="$(sha256sum "$tmp/$3" | cut -c1-64)"
  [ -n "$want" ] && [ "$want" = "$got" ] || { echo "checksum mismatch for $3"; exit 1; }
}

unzip_one() { # zip member dest
  python3 -c 'import sys, zipfile; open(sys.argv[3], "wb").write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))' "$1" "$2" "$3"
  chmod 755 "$3"
}

echo "== ffmpeg"
# Capture first: `ffmpeg | grep -q` would SIGPIPE ffmpeg and fail under pipefail.
has_libass() { command -v ffmpeg >/dev/null && [[ "$(ffmpeg -hide_banner -filters 2>/dev/null)" == *" ass "* ]]; }
if has_libass; then
  echo "already installed: $(ffmpeg -version | head -1)"
elif command -v apt-get >/dev/null; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq ffmpeg python3 curl ca-certificates
  has_libass || { echo "ffmpeg from apt has no libass filter"; exit 1; }
else
  echo "install ffmpeg (built with libass) with your package manager, then re-run"; exit 1
fi

echo "== subtitle fonts"
# libass finds fonts via fontconfig. Without Arial it silently falls back to DejaVu Sans (wider,
# smaller), so burned-in captions stop matching the browser preview. Liberation is metric-
# compatible with Arial/Helvetica, Times New Roman and Courier New. Impact, Verdana and Georgia
# need ttf-mscorefonts-installer (Microsoft EULA), left as a manual choice.
if [[ "$(fc-match -f '%{family}' Arial 2>/dev/null)" == *Arial* || "$(fc-match -f '%{family}' Arial 2>/dev/null)" == *Liberation* ]]; then
  echo "already installed: Arial -> $(fc-match Arial)"
elif command -v apt-get >/dev/null; then
  sudo apt-get install -y -qq fonts-liberation
else
  echo "warning: no Arial-compatible font; install Liberation fonts with your package manager"
fi

echo "== yt-dlp"
base=https://github.com/yt-dlp/yt-dlp/releases/latest/download
fetch "$base/$ytdlp_asset" "$base/SHA2-256SUMS" "$ytdlp_asset"
install -m 755 "$tmp/$ytdlp_asset" "$BIN/yt-dlp"
echo "yt-dlp $("$BIN/yt-dlp" --version)"

echo "== deno"
base=https://github.com/denoland/deno/releases/latest/download
fetch "$base/$deno_asset" "$base/$deno_asset.sha256sum" "$deno_asset"
unzip_one "$tmp/$deno_asset" deno "$BIN/deno"
"$BIN/deno" --version | head -1

echo "== bun"
if command -v bun >/dev/null; then
  echo "already installed: bun $(bun --version)"
else
  base=https://github.com/oven-sh/bun/releases/latest/download
  fetch "$base/$bun_asset" "$base/SHASUMS256.txt" "$bun_asset"
  unzip_one "$tmp/$bun_asset" "${bun_asset%.zip}/bun" "$BIN/bun"
  echo "bun $("$BIN/bun" --version)"
fi

if [ "${1:-}" = "--autoframe" ]; then
  echo "== OpenCV venv (shorts auto-framing)"
  command -v apt-get >/dev/null && ! python3 -c 'import ensurepip' 2>/dev/null && sudo apt-get install -y -qq python3-venv
  python3 -m venv "$ROOT/.venv-face"
  "$ROOT/.venv-face/bin/pip" install -q --upgrade opencv-python-headless
  echo "OpenCV $("$ROOT/.venv-face/bin/python" -I -c 'import cv2; print(cv2.__version__)')"
  if [ -f "$ROOT/.env" ] && ! grep -q '^FACE_PYTHON=' "$ROOT/.env"; then
    echo "FACE_PYTHON=$ROOT/.venv-face/bin/python" >> "$ROOT/.env"
    echo "added FACE_PYTHON to .env"
  fi
fi

case ":$PATH:" in *":$BIN:"*) ;; *) echo; echo "Note: $BIN is not on PATH in this shell. Open a new login shell or: export PATH=\"$BIN:\$PATH\"" ;; esac
