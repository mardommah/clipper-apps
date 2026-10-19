# Clipper

Self-hosted YouTube clipper. Paste a link, trim a range, burn in subtitles, export as landscape or Shorts (9:16). Finds clip-worthy moments from the transcript, YouTube "Most replayed" data, and optionally an LLM.

Built to run on a small home PC (2 cores, 4 GB RAM) behind a Cloudflare Tunnel. No Docker, Redis or nginx: one Bun binary, one SQLite file.

## Features

- Trim with a live preview, landscape or Shorts output, manual or face-following crop for Shorts
- Burned-in subtitles (manual subs or YouTube auto captions) with preset or custom styles
- Moment finder: transcript heuristics (EN + ID) and replay peaks, plus optional AI suggestions
- Background job queue with live progress (SSE), resumes after reload and server restart
- Web Push / local notification when a clip is done, share sheet on phones
- Trending Indonesian podcasts on the home screen (optional)
- Google sign-in, access limited to an email allowlist or to Google Console test users
- Installable PWA

## Stack

Bun (runtime, tests, single-binary build), Hono API, Svelte 5 + Vite + Tailwind v4, bun:sqlite, zod. Video work is done by `yt-dlp` and `ffmpeg`.

## Requirements

- [Bun](https://bun.sh) 1.4+
- `yt-dlp` and `deno` (yt-dlp needs a JS runtime for YouTube)
- `ffmpeg` built with libass (subtitles)
- `cloudflared` for public access
- Optional: Python with `opencv-python-headless` for "Follow faces" on Shorts

`make install-deps` installs them on Debian/Ubuntu (ffmpeg from apt; yt-dlp, deno and bun as checksum-verified release binaries in `~/.local/bin`, no sudo). Re-run it to update yt-dlp when YouTube breaks it. `make install-autoframe` adds the OpenCV venv. `make check-deps` verifies all of these.

## Quick start (local)

```bash
make install
cp .env.example .env    # then fill it in, see below
make dev                # API on :3000, app on http://localhost:5173
```

For local work without Google credentials, put `AUTH=off` in `.env`. Never use it on a public host.

## Configuration

Everything lives in `.env` (Bun loads it automatically). `.env.example` documents every key. `.env` is gitignored; keep it `chmod 600`.

### Google sign-in (required)

The whole app needs a session. The server refuses to start without these:

| Key | Value |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth client of type "Web application" |
| `PUBLIC_URL` | Origin the browser sees: `https://<tunnel-host>` in prod, `http://localhost:5173` in dev |
| `ALLOWED_EMAILS` | Comma-separated accounts, or `*` (see below) |

In Google Cloud Console → APIs & Services → Credentials, add these **Authorized redirect URIs**:

- `https://<tunnel-host>/api/auth/callback`
- `http://localhost:5173/api/auth/callback` (dev)

"Authorized JavaScript origins" can stay empty: sign-in runs on the server.

**Who can sign in:**

- **Allowlist:** `ALLOWED_EMAILS=alice@example.com,bob@example.com`. Everyone else is refused.
- **Google Console test users:** `ALLOWED_EMAILS=*`, keep the OAuth consent screen in **Testing** status and add accounts under Test users (max 100). Publishing the consent screen while using `*` opens the app to every Google account.

### Optional features

Each is off until its keys are set; the UI hides it.

| Feature | Keys |
|---|---|
| AI moments | `HERMES_BASE_URL` (self-hosted Hermes, tried first), `SUMOPOD_API_KEY` and/or `CF_ACCOUNT_ID` + `CF_AI_TOKEN` (Cloudflare Workers AI) |
| Trending podcasts | `YOUTUBE_API_KEY` (YouTube Data API v3, restrict the key to that API) |
| Web Push | `make vapid-keys` writes `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` |
| Follow faces (Shorts) | `FACE_PYTHON` pointing at a Python with OpenCV |
| Past YouTube "not a bot" / 429 blocks | No key: upload a cookies.txt of a spare Google account in the app under Settings (stored as `data/youtube-cookies.txt`) |
| Upload to YouTube | `YOUTUBE_UPLOAD=on` (uses the sign-in OAuth client, see below) |

**Upload to YouTube** posts a finished clip to the signed-in user's own channel, with optional AI title, description and tags (needs an AI provider). Setup in Google Cloud Console, same project as sign-in:

1. Enable **YouTube Data API v3**.
2. OAuth consent screen → Data access: add the scope `https://www.googleapis.com/auth/youtube.upload`.
3. Credentials → the sign-in OAuth client → add redirect URIs `https://<tunnel-host>/api/youtube/callback` (and `http://localhost:5173/api/youtube/callback` for dev).

Each user presses **Connect YouTube** once; the refresh token is stored in `data/clipper.db`. Limits set by Google, not by this app:

- Uploads from an API project that has not passed Google's audit are locked **private**. Publish them in YouTube Studio, or request the audit.
- One upload costs 1600 of the default 10,000 daily quota units: about 6 uploads a day per project.
- While the consent screen is in **Testing**, the refresh token expires after 7 days; the app then asks to connect again.

Tuning: `CONCURRENCY` (default 1), `MAX_QUEUE` (20), `FFMPEG_PRESET` (`veryfast`), `DATA_DIR` (`./data`).

## Deploy

The server binds `127.0.0.1:3000`; only `cloudflared` should reach it. Create a tunnel in the Cloudflare Zero Trust dashboard, point its public hostname at `http://127.0.0.1:3000`, and put the token in `.env.tunnel` (not `.env`) as `TUNNEL_TOKEN`, then `chmod 600 .env.tunnel`. If the machine already runs `cloudflared` for another app, add a public hostname to that tunnel instead and run make with `TUNNEL=existing` (no `.env.tunnel`, no `clipper-tunnel` service).

Before any deploy, `make check-env` verifies the production `.env` without printing values: sign-in keys set, `TUNNEL_TOKEN` only in `.env.tunnel`, `PUBLIC_URL` on https, no `AUTH=off`.

**PM2 (one command, run on the server):**

```bash
make deploy-pm2
```

Requires a clean working tree. Pulls, installs, runs `check-deps`, `check-env`, type check and tests, compiles `dist/clipper`, then starts or reloads it under PM2 and enables start on boot. Run the tunnel alongside it (`make tunnel` or the systemd unit).

**systemd:**

Edit `User` and the `/opt/clipper` paths in `deploy/clipper.service` and `deploy/clipper-tunnel.service`, then:

```bash
make service-install
```

The binary must run with the project root as its working directory: it serves `dist/web` and reads `scripts/` and `models/` from there. It is built for `bun-linux-x64-baseline`, so it also runs on older CPUs without AVX2 (like the target i3-2120).

## Make targets

```
make dev              API (watch) + Vite dev server
make check            svelte-check + tsc
make test             bun test
make build            frontend into dist/web
make start            build + run production server from source
make compile          dist/web + dist/clipper single binary
make install-deps     install/update ffmpeg, yt-dlp, deno, bun
make install-autoframe  install-deps + OpenCV venv for "Follow faces"
make check-deps       yt-dlp, deno, ffmpeg (libass), optional OpenCV
make check-env        validate production .env
make vapid-keys       generate Web Push keys into .env
make deploy-pm2       full deploy under PM2
make service-install  install systemd units
make tunnel           run the Cloudflare Tunnel in the foreground
make clean            remove dist and cached clips/subtitles (keeps the database)
```

## Data and retention

All state is under `data/`:

- `clipper.db` (SQLite): job queue, sign-in sessions (30 days), AI results cache (`AI_CACHE_DAYS`, default 30)
- `clips/`: finished clips, deleted after 1 hour
- `subs/`: subtitle cache, deleted after 6 hours
- `work/`: scratch space, wiped on start

## Project layout

```
src/shared/   types and logic used by both server and web (subtitles, moment detection)
src/server/   Hono routes, job queue, yt-dlp/ffmpeg, auth, AI, trending, push
src/web/      Svelte app, components, PWA assets
scripts/      VAPID key generator, face detection script
deploy/       systemd units
```

Contributor notes and conventions are in `CLAUDE.md`.
