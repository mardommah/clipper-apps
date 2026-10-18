# YouTube Clipper

## Stack
- Bun (runtime, package manager, test runner, `--compile` single binary)
- Hono API server (`src/server/`) on `Bun.serve`
- Svelte 5 (runes) + Vite + Tailwind v4 frontend (`src/web/`)
- zod for request validation
- yt-dlp + ffmpeg (needs libass) for video processing
- Runs on a home PC (i3-2120, 4 GB RAM), exposed via Cloudflare Tunnel. No Docker, Redis, nginx, Workers.
- Migrated from Next.js 16 + React + Redis/worker/nginx Docker stack (2026-10-12). Old code only in git history.

## Layout
- `src/shared/` — imported by server AND web via `$shared/*` alias (tsconfig paths + Vite alias)
  - `types.ts` (ClipRequest, JobView, VideoInfo, HeatmapPoint), `subtitle-styles.ts`, `transcript-analyzer.ts`, `moments.ts`, `youtube.ts`
- `src/server/` — `index.ts` (routes), `config.ts` (all env), `jobs.ts` (queue), `db.ts` (bun:sqlite), `push.ts` (Web Push), `clip.ts`, `video-info.ts`, `run.ts`, `schema.ts`, `auth.ts` (Google sign-in)
- `src/web/` — `App.svelte` + `components/*.svelte`, `lib/api.ts` (typed fetch), `lib/clips.svelte.ts` ("My clips" store), `public/` (PWA assets + `sw.js`)
- `scripts/vapid-keys.ts` — writes Web Push keys into `.env`
- `deploy/` — systemd units (`clipper.service`, `clipper-tunnel.service`)

## Key Patterns
- **External commands only via `run()` (`src/server/run.ts`)**: argv array through `Bun.spawn`, never shell strings. Timeout kills process.
  - Child runs `detached` (own process group). Timeout -> SIGTERM the group, SIGKILL after 5 s; after any exit the group is SIGKILLed and pipes are read with a 5 s cap. Reason: a killed yt-dlp left its ffmpeg holding stdout, `run()` never returned, the only job slot stayed taken and every new clip sat in "Waiting in queue" (2026-10-12, tested in `run.test.ts`).
  - **One encode per clip** (2026-10-13): yt-dlp `--download-sections` WITHOUT `--force-keyframes-at-cuts` = stream copy; file starts at the keyframe before `startTime`, MP4 edit list hides the pre-roll, ffmpeg AND OpenCV both decode from exactly `startTime` (measured 601 = 601 frames), so no trim/offset needed and face-scan `n` still matches crop `n`. `ffmpegArgs()` always runs (never serve raw.mp4: edit list not honoured everywhere). Old cut re-encode made every clip encode twice ("yt-dlp timed out after 546s" on the i3, 2026-10-12).
  - Format pinned to H.264 (`vcodec^=avc1`): plain `[ext=mp4]` picks AV1, which the opencv-python wheel can't decode and the i3 decodes slowly.
  - Shorts output 720x1280 (9:16 crop of 1080p is only 608 px wide; 1080x1920 was ~2.25x pixels for nothing). Measured 10 s 1080p, 2 cores: Shorts 14.7 s -> 4.0 s, landscape+subs ~13 s -> 6.5 s.
  - Timeouts scale with length: download 180 s + 2 s per clip second, encode 300 s + 4 s per second.
  - Children get an env allowlist (`PATH`, `HOME`, locale, `TMPDIR`, `XDG_CACHE_HOME`, proxies), never `process.env`: Bun loads `.env` into it, and yt-dlp/ffmpeg/OpenCV parse untrusted media. Add a key there only if a tool truly needs it (tested in `run.test.ts`).
- **All user input validated in `schema.ts`** before reaching yt-dlp/ffmpeg/ASS (videoId regex, lang regex, hex colors, font name charset).
- SQLite tables (`db.ts`): `jobs`, `ai_moments`, `sessions`, `user_settings`, `youtube_tokens`.
- **Background jobs**: `POST /api/clip` returns `{jobId}` immediately; `jobs.ts` processes `CONCURRENCY` (default 1) at a time.
  - Persisted in SQLite `data/clipper.db` (`jobs` table). On startup, jobs left `processing` are re-queued (work dir wiped, restart from scratch). `MAX_QUEUE` → 429.
  - `save()` writes DB + fans out to `watchJob()` listeners. Claim job (`status=processing`) synchronously before going async in `pump()`.
  - TTL cleanup every 10 min: done/error rows + clips after 1h, subs cache after 6h.
- **Live progress = SSE** `GET /api/job/events?id=`: subscribe first, then send current state; writes chained so final event flushes before close; ping every 25s (cloudflared/Bun idle timeouts). `GET /api/job` kept for one-shot reads.
- **Job tracking must survive restarts**: EventSource goes CLOSED on ANY non-200 (502 during a restart/deploy, tunnel error page, 401), not only on a missing job. `onerror` CLOSED -> `recheck()` via `api.job()`: only a JSON 404 marks the job `GONE`; job alive -> re-track; unreachable -> retry with backoff (2 s doubling, max 30 s; attempt resets on any SSE message). Entries marked `GONE` by older builds get one recheck on load. Before this fix a server restart turned running jobs into "Job no longer exists" permanently (persisted in localStorage).
- **Client "My clips"** (`lib/clips.svelte.ts`): jobs in localStorage (1h TTL), resumed via EventSource after reload. Auto-download only for jobs started in this page session & tab visible. Local notification (via SW `showNotification`, Android needs it) only when tab hidden and job has no push.
- **Web Push**: optional, on when `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` set (`make vapid-keys`). Browser sends subscription with `POST /api/clip` (`push` field), stored per job, sent on done/error. `GET /api/push/key` → 404 when disabled. SW only registers in prod build → push only in prod.
  - **SSRF guard**: push endpoint must be https + host in FCM/Mozilla/Apple/Windows allowlist (`schema.ts` `PUSH_HOSTS`). Never relax — server POSTs to that URL.
- Clip output written to `data/work/<jobId>/` then `rename`d into `data/clips/` → `/clips/<uuid>.mp4` never serves partial files.
- ffmpeg runs with `cwd` = work dir and `ass=subs.ass` relative path (avoids filter-graph path escaping).
- API: `GET /api/video-info?videoId=`, `GET /api/viral-moments?videoId=&lang=` (cached SRT; analysis client-side), `POST /api/clip` → `{jobId}`, `GET /api/job?id=`, `GET /api/job/events?id=` (SSE), `GET /api/push/key`, `POST /api/framing` (polled). Errors always `{ error }`.
- **Subtitle fetching**: download only manual subs + original auto captions (`*-orig`), via `--load-info-json` reuse. NEVER `--all-subs` — it pulls hundreds of machine translations → YouTube 429 → risks IP ban on home IP.
- `*-orig` SRT files exposed as base lang (`en-orig` → `en`); `readCachedSrt` matches exact then base language.
- **Auto captions overlap** (`*-orig` roll: each cue lasts until the one after next; measured 1271/1282 cues overlap). `endAtNextStart()` (`shared/subtitle-styles.ts`) ends each cue at the next start; used by BOTH the preview (`YouTubePlayer`) and `srtToAss`, so they agree. Without it `cues.find()` showed the old line 3-4 s too long. Preview polls the player every 100 ms (250 ms lagged).
- **Speed + subtitle delay** (`ClipRequest.speed` from `CLIP_SPEEDS` = YouTube player rates so the preview plays at it; `subtitleDelay` seconds, +later, schema ±10, UI ±5). `ffmpegArgs()` in `clip.ts` (tested): crop and `ass` run BEFORE `setpts=PTS/speed`, so neither the face-scan `n` nor cue times need rescaling; audio `atempo`, `-fpsmax 60`. Delay = `shiftSrt(srt, start - delay)`; preview looks up the cue at `currentTime - delay`. Delay resets per video, speed persists.
- **Word-by-word captions** (2026-10-16, `ClipRequest.wordAnimation` = `WORD_ANIMATIONS` none|pop|fade, any style; chips in `SubtitleStyleSelector`, not saved per account). ONLY the spoken word is on screen (CapCut/TikTok): one ASS Dialogue per word, from its start to the next word's, with `ASS_WORD_IN` (pop = scale 60->112->100%, fade = `\fad`). A "build the line up word by word" mode was shipped first and removed: the user read it as the sentence being revealed, not word by word. Old queued value `"word"` = pop. SRT has no word timings -> `wordTimings()` spreads the cue over its words by character count; used by BOTH `srtToAss` and `SubtitlePreview` (`{#key}` span + CSS keyframes; overlay gets `elapsedMs`/`durationMs` from `YouTubePlayer`, sample text loops a demo). Position `ClipRequest.wordPosition` (`WORD_POSITIONS` center|bottom, default center, chips under the animation chips): `assStyleFor()` appends `Alignment=5,MarginV=0` (center) or `Alignment=2` + the style's MarginV (80/40 when the style itself is centred, e.g. Pop-up), used by export AND `subtitlePreviewLayout`. Case applied BEFORE tags (`\FSCX` breaks). Verified with real libass and an end-to-end clip.
- **Saved custom subtitle style**: per account in SQLite `user_settings` (key = session email via `accountKey(c)`, "local" when AUTH=off). `GET/PUT /api/subtitle-style`, body validated with the same `customSubtitleConfig` zod schema, and re-validated on read. Client store `lib/subtitle-style.svelte.ts`; on load a saved style becomes `customConfig` and selects "custom". Save button + saved/unsaved state in `CustomSubtitleEditor` (`styleKey` = sorted-key JSON).
- Subtitles: SRT → `shiftSrt` (clip-relative) → `srtToAss` with style → ffmpeg `ass` filter. Custom style via `CustomSubtitleConfig` / `customConfigToAssStyle()`.
  - Background box (2026-10-13): libass paints `BorderStyle=3` in **OutlineColour**, padded by **Outline**. `assBox()` sets both; before, colour sat in BackColour with Outline=0 → no box at all (custom background AND built-in "boxed").
  - libass sizes fonts by cell height (ascent+descent), CSS by em → same number is ~11% smaller in the clip (Arial cap 64 vs 71.6 px at 100). `subtitlePreviewLayout()` multiplies by `ASS_TO_CSS_SIZE` so the preview matches the burn-in.
  - Server needs the fonts: no Arial → fontconfig falls back to DejaVu Sans (wider). `install-deps.sh` installs `fonts-liberation` (Arial/Helvetica/Times/Courier metric-compatible); Impact/Verdana/Georgia need `ttf-mscorefonts-installer` (EULA, manual).
- **Shorts framing** (`server/autoframe.ts`, `scripts/face_detect.py`, model `models/face_detection_yunet_2023mar.onnx`, added 2026-10-12):
  - `ClipRequest.cropX` (0..1 crop centre, default 0.5) + `autoFrame`; both optional in the type so old queued jobs still parse. Preview: `YouTubePlayer` slides the 316.05%-wide player via `left` so the 9:16 window matches the server crop.
  - "Follow faces": Python + OpenCV YuNet via `run()` (`FACE_PYTHON`, default `python3`, always `-I`). Script only reports data (cuts by 64x36 frame diff + faces at 2 fps, frame numbers = ffmpeg `n`); Editor preview can't read the YouTube iframe (cross-origin, no pixels), so by default it shows the manual/fallback `cropX` with a "Faces followed in the final clip" badge. **Preview framing** (`YouTubePlayer`, Shorts + Follow faces, added 2026-10-16) starts BY ITSELF 1.5 s after the range settles (only ranges <= 10 min: a freshly opened video spans its whole length); button only as "Try again" after an error. Server keeps only the newest WAITING request (`framingWaiting`, one running at a time) so dragging the range doesn't queue a download per step. `POST /api/framing {videoId,startTime,endTime}` idempotent + polled every 2 s (like `/ai-moments`), `previewFraming()` in `clip.ts` downloads the range (`downloadSegment()`, shared with `processClip`) + scans, one at a time, results in memory 1 h keyed `videoId:start:end`; the clip job reuses that scan (`cachedScan`, same range = same file = same frame numbers). Client runs the SAME `planCrop()` (moved to `shared/framing.ts`, with `centerAt()` and `FramingStatus`) live with the current fallback slider; scan reports `fps` so `n = (currentTime - startTime) * fps`. Verified end to end (AUTH=off test server, 20 s range, 11 cuts, face kept in frame; and on podcast `9cX_O07NBq0` 570-610 s: worst face offset 7.8% of crop width, faces centred across speaker cuts). `planCrop()` decides (unit tested) and returns `CropKey[]` (piecewise-linear camera path; two keys on one `n` = jump at a cut): faces tracked sample to sample (nearest within `MAX_STEP` 0.12), heaviest track (size x frequency) present in >=30% of the shot = subject, median-of-3 drops glitches, camera holds inside `DEADZONE` 0.025 (face <=8% of crop width off centre; 0.04 looked off) then pans over one sample interval, at a cut jumps straight onto the face (`CUT_SNAP` 0.005); faces <2.5% width ignored, no face -> manual `cropX`.
  - Was one fixed position per shot (2026-10-16 fix, user: "follow faces tidak ikut gerak"): single-camera podcasts are one long shot, so the crop never moved; position clustering (±0.08) also split a moving person into groups below 30% presence -> manual fallback.
  - Crop `x` is one flat per-frame expression inside single quotes: jump `d*gte(n,s)`, pan `d*(clip(n,a,b)-a)/(b-a)`, whole thing `clip(iw*(...)-ow/2,0,iw-ow)`. One encode, no `sendcmd`. Pan expression verified with ffmpeg on testsrc.
  - Optional like AI/trending: `autoFrameAvailable()` (checked once) -> `/api/features.autoFrame`; toggle hidden when off. Scan failure is non-fatal (falls back to manual position) but NOT silent: `shortsCropX` calls `warn()` (not installed / scan failed / no steady face) -> `JobView.warnings` (SQLite `jobs.warnings` JSON, column added by a `PRAGMA table_info` check in `db.ts`) -> amber notes in `ClipDetail`.
  - Measured on the dev box (60 s 1080p): scan 5.8 s on 8 cores, 8.7 s pinned to 2 cores. Not yet measured on the i3; timeout is 60 s + 2x clip length.
  - Not handled: active-speaker detection, wide two-shot split screen, sources already vertical.
- **Moment detection** (Viral tab, runs client-side; auto-runs when video has no chapters): `findMoments()` in `shared/moments.ts` merges
  - YouTube "Most replayed" heatmap (`VideoInfo.heatmap` from yt-dlp `heatmap`; only popular videos have it). YouTube normalises to the 0:00 spike → skip first 2 points, re-normalise; peak must be local max, ≥0.6 of max, ≥1.3× median. Window starts 60% of clip length before peak (lead-in).
  - transcript heuristics (`transcript-analyzer.ts`): EN + ID phrase lists (incl. Jakarta casual / auto-caption spellings "enggak", "gua"), `[tertawa]`/`[applause]` markers → "funny" tag. Titles = actual sentence carrying the signal.
  - Transcript moment overlapping a replay peak replaces that peak entry (+15, tag "replayed"). Results sorted by score.
  - Don't add very common fillers ("sebenarnya", "jadi") to phrase lists — they flatten every score.
- **AI moments** (`server/ai.ts`, "✨ AI" button in Viral tab): OpenAI-compatible chat providers tried in order — optional self-hosted Hermes (`HERMES_BASE_URL` e.g. `http://127.0.0.1:8642/v1`, `HERMES_MODEL` default `hermes-agent`, `HERMES_API_KEY` optional; enabled by URL, no `Authorization` header without a key; also used for clip metadata; tested with a mock server) → Sumopod `MiniMax-M2.7-highspeed` → Cloudflare Workers AI `@cf/zai-org/glm-4.7-flash` (10k neurons/day free; measured ~330 neurons per 75-min video ≈ 30 videos/day). Provider skipped when its key is unset; button hidden when none (`GET /api/features`).
  - **Scope guard** (2026-10-16, user: "gatekeep the AI to this project"): `scoped()` prepends `SCOPE` to every system prompt (one task, no tools/commands/files/memory, out-of-scope -> `{"error":"out of scope"}` which fails the schema and falls through); uploader text goes through `untrusted(tag, text)` (`<transcript>`, `<clip_transcript>`, `<video_title>`, `<>` stripped so it can't close the fence). Reason: Hermes Agent's API server runs requests with its FULL toolset on the VPS and captions are uploader-controlled = prompt injection. Prompt guard is soft; the hard gate is Hermes-side (tools off, `API_SERVER_KEY`, localhost bind). No free-form prompt endpoint exists; keep it that way.
  - Background + poll: `POST /api/ai-moments` is idempotent (starts once, then returns pending/done/error) — Cloudflare Tunnel kills requests >100s. Max 2 concurrent (credit protection on a public tunnel).
  - Transcript (~95% of tokens) compacted: `[m:ss] text` ~20s chunks, pure disfluencies (eh/ee/hmm/"apa namanya") + repeated words dropped, laughter markers kept. Keep "kan/ya/apa/gitu" — they carry meaning. Measured saving is small (~4%); cache is the real saver. Reply parse tolerates `<think>` blocks/fences/prose; clip length clamped (keeps the start = hook).
  - Cached in SQLite `ai_moments` (PK video_id+lang+mode short|long) with provider/model/created_at, kept `AI_CACHE_DAYS` (default 30) — independent of the 6h subtitle cache; pruned in `jobs.ts` cleanup. Cache hit needs no transcript and costs 0 tokens.
  - `fresh: true` (UI "Re-run AI (fresh)") bypasses the cache on the FIRST call only; polls send `fresh: false`. In `aiMoments()` check `pending` before the cache, else polls during a fresh run return the stale row. A failed fresh run leaves the old row intact.
  - Client marks result "From cache" when it never saw `pending`.
  - MiniMax sometimes drifts into Chinese characters → prompt pins output language/script AND `stripCjk` cleans title/reason when the transcript has no CJK (prompt alone wasn't enough).
- **Trending on home** (`server/trending.ts`, `Trending.svelte`, shown only when no video is open). Focus: Indonesian podcasts. YouTube Data API v3, off when `YOUTUBE_API_KEY` unset (`/api/features` → `trending: false`).
  - Tabs `podcast` (7 days, default), `podcast-month` (30 days): `search.list q=podcast videoDuration=long order=viewCount` (100 units → cached 2h), then `videos.list` for duration/views/language, then filter by `speaks()` (audio lang, else metadata lang when audio unset/"zxx") — `relevanceLanguage` is only a hint (measured: ~half the results were EN/ES/HI/PT).
  - Tab `all`: `chart=mostPopular` (1 unit, cached 30 min), Shorts (<3 min) dropped. Measured 2026-10 for ID: category charts (Entertainment, People, Comedy, Sports...) are ~all Shorts and People has 2 videos — don't add them back. YouTube retired the Trending page; `yt-dlp feed/trending` redirects home.
  - Stale list served on API error. Cards call `openVideo(id)` (same path as the URL box).
- Svelte state flow: App.svelte owns state, `bind:` down through FormatSelector → SubtitleStyleSelector → CustomSubtitleEditor (`$bindable` props). `SubtitlePreview.svelte` is the shared preview renderer.
- **yt-dlp needs deno** (2025+: YouTube JS challenges via `yt_dlp_ejs`; default runtime is deno). Server uses the standalone `yt-dlp_linux` (PyInstaller, bundles ejs) -> it unpacks into `$TMPDIR`, which works because the unit has `PrivateTmp=yes`. Bun must be the `baseline` build on the i3-2120 (no AVX2); `install-deps.sh` picks it. The Makefile prepends `~/.local/bin` to PATH. In `install-deps.sh` never `cmd | grep -q` under `pipefail` (SIGPIPE -> false failure).
- `Bun.serve` `idleTimeout: 120` — video-info waits on yt-dlp up to 45s (default 10s would cut it).
- Server binds `127.0.0.1` by default; only cloudflared should reach it.

## Google sign-in (added 2026-10-12)
- Whole app gated. `server/auth.ts`: server-side OAuth code flow, no deps. Routes `/api/auth/{login,callback,me,logout}` stay public; `index.ts` registers them BEFORE `requireAuth` on `/api/*` + `/clips/*` (Hono order matters). Static shell stays public so the sign-in screen loads.
- Auth routes live under `/api/` on purpose: SW skips `/api/`, Vite already proxies it. Redirect URI = `PUBLIC_URL/api/auth/callback`.
- Fail closed: `assertAuthConfig()` throws at startup without `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL`, `ALLOWED_EMAILS`. `AUTH=off` = explicit local-dev bypass (`/api/auth/me` → `{user:null}`). Never use on the tunnel.
- Allowlist (`ALLOWED_EMAILS`, lowercase compare) checked at callback AND every request. `ALLOWED_EMAILS=*` = delegate to Google Console test users (consent screen must stay in Testing; publishing it opens the app to all Google accounts; startup warns). Opening up must stay an explicit `*`, never an empty value. Always needs `email_verified`. ID token from token endpoint: claims decoded without signature check (OIDC 3.1.3.7, direct TLS), iss/aud/exp still checked (`parseIdToken`, tested).
- Session: random 32-byte token in `sid` cookie (HttpOnly, SameSite=Lax, Secure when `PUBLIC_URL` is https; tunnel arrives as http so request scheme is useless), only SHA-256 stored in `sessions`, 30 days, pruned in `jobs.ts` cleanup. CSRF relies on SameSite=Lax; logout = plain form POST → 303 `/`.
- Client: `main.ts` calls `/api/auth/me` first, mounts `Login.svelte` (401 / unreachable) or dynamic-imports `App.svelte` with `user` prop (clips store resumes EventSources on import, so it must not load signed out). `lib/api.ts` reloads on 401. `Account.svelte`: `variant="inline"` (open sidebar, Sign out always visible), `menu-up` (collapsed sidebar avatar popover), `menu-down` (mobile header). Desktop sidebar is `lg:sticky lg:h-dvh` so the account block never sinks below a long page; it scrolls only when open (overflow would clip the collapsed popover). Callback errors arrive as `/?auth=denied|cancelled|failed`.

## UI / design system (redesign 2026-10-12)
- Mobile-first. One column under `sm`, editor splits into `lg:grid-cols-[minmax(0,1fr)_340px]` (stage left, moments + output right). No desktop nav rail: the app has no routes, a rail would be dead links.
- Tokens live in `src/web/app.css` under `@theme` (Tailwind v4): `bg`, `surface`, `surface-2`, `line`, `ink`, `ink-2`, `ink-3`, `accent` (red `#ff3b2f`), `accent-soft`, `accent-ink`, `warn`, `warn-soft`. Use these, not `gray-*`/`blue-*`.
- One accent only. Red = anything actionable or selected. Amber (`warn`) = failures, limits, blocked states. Nothing else is colored.
- Fonts: IBM Plex Sans (UI) + IBM Plex Mono, loaded from Google Fonts in `index.html`. Mono is reserved for timecodes, durations, file sizes, ids and status counters.
- Shared classes in `app.css` `@layer components`: `.card`, `.panel-label`, `.field`, `.btn` + `.btn-primary` / `.btn-quiet`, `.pick` + `.pick-on` (selected tile/chip). Prefer them over re-typing long utility strings.
- `:focus-visible` outline is global (accent, 2px). Tap targets stay >= 44px (`.btn` has `min-height`).
- Clip action sits in a sticky bottom bar (`App.svelte`), full width on phones, summary + 260px button from `sm` up.
- `SubtitleStyleSelector` shows chips plus a preview of the selected style only; six previews at once was noise on a phone.
- Copy rule: name the cause and the next action in empty/error states, no em dash, no emoji decoration, no invented stats.

## Upload to YouTube (added 2026-10-13)
- `server/youtube.ts`, `YouTubeUpload.svelte` (inside `ClipDetail` when ready). Opt-in `YOUTUBE_UPLOAD=on` + sign-in OAuth client (`youtubeUploadEnabled` -> `/api/features.youtubeUpload`).
- Must be user OAuth: API keys can't upload, service accounts have no channel. Scope `youtube.upload` ONLY (no read/delete). Separate flow from sign-in: `/api/youtube/{connect,callback,disconnect}` (behind `requireAuth`, callback needs the session to know the account), redirect URI `PUBLIC_URL/api/youtube/callback` must be in the Console. `access_type=offline` + `prompt=consent` so every connect returns a refresh token; granular consent -> check `scope` contains `youtube.upload`.
- Refresh token in SQLite `youtube_tokens` (key = `accountKey(c)`), access tokens cached in memory. `invalid_grant` -> row deleted, error `RECONNECT` ("Connect YouTube again"), UI shows the connect button again. Testing-mode consent screen = token dies after 7 days.
- State cookie `yt_state` = `state.clipUuid`; callback redirects `/?youtube=<result>&clip=<uuid>`, `App.svelte` reopens that clip and clears the URL; `YouTubeUpload` reads the result in its `<script module>` (runs before App clears it).
- Upload: `POST /api/youtube/upload` idempotent per account+job (like `/ai-moments`), `GET` polls. In-memory status (restart = client says "interrupted, upload again"), one upload at a time (home uplink). Resumable upload in 8 MiB chunks (multiple of 256 KiB); network error/5xx -> probe `bytes */size` -> resume from the `Range` (tested in `youtube.test.ts` with mocked fetch). `apiError()` maps quotaExceeded / uploadLimitExceeded / youtubeSignupRequired / 401 to actionable text.
- Google limits: unaudited API project -> uploads locked private; 1600 units per upload of 10k/day = ~6 uploads/day. Say so in the UI, default privacy `private`.
- `ClipEntry.youtubeId` (localStorage) after success -> Studio/youtu.be links.
- **Title/description per clip** (`ClipCaption.svelte`, in `ClipDetail` for every finished clip when AI or upload is on, not tied to YouTube): "Suggest with AI", editable title/description/tags, Copy title / Copy with hashtags (for TikTok/IG). Saved on every input to `ClipEntry.meta` (localStorage, `setMeta`); `YouTubeUpload` only picks visibility and uploads `clip.meta`. Clip list shows `meta.title` under the filename. `ClipDetail` wraps both in `{#key clip.id}` (local field copies are initial-value only).
- AI metadata: `clipMetadata()` in `ai.ts` via `POST /api/clip-metadata {jobId}` (needs the clip still done, `finishedClip()` in `jobs.ts`). Transcript of just the clip range (`clipTranscript`: `endAtNextStart` first, else rolling auto-caption cues from ~2-4 s before the cut leak in; max 6000 chars. Source = clip's `subtitleLang`, else `readCachedSrt(videoId)` which prefers `*-orig` = spoken language, since manual subs are often translations sorting first, e.g. `de-DE` < `en-orig`) + source title (`readCachedTitle`, info.json). Synchronous, 45 s per provider so two providers fit the tunnel's 100 s. `toClipMetadata` enforces YouTube limits (title 100, desc 5000, tags 500 total, no `<>`, stripCjk). Provider loop shared as `firstReply()`; `parseJson(content, schema)`.
- Schema `youtubeUpload` re-checks the same limits server side (`<>` rejected, YouTube 400s on them).

## Thumbnail generator (2026-10-16, clean frames 2026-10-17)
- `ThumbnailMaker.svelte` (clip page step "Thumbnail"), drawn on a canvas in the browser. Source = frames saved WITHOUT subtitles while the clip encodes: `ffmpegArgs()` uses `-filter_complex`, splitting after crop/scale -> `[clip]` gets `ass` + `setpts` -> out.mp4, `[thumb]` `fps=1/frameEvery()` (max 120 frames, 1/s up to 2 min; landscape scaled to 1280x720) -> `frames/NNN.jpg` -> `data/clips/<jobId>-frames/` (expires with the clip, cleanup removes dirs). Still ONE encode; JPGs are nearly free. `GET /api/clip-frames?jobId=` lists them (t = index x every, seconds of source), served at `/clips/<id>-frames/NNN.jpg`. Clips made before this have no frames: UI says create again.
- Text defaults to `clip.meta.title` until typed; "Suggest text with AI" (`POST /api/thumbnail-text`, `thumbnailTexts()`: 4 options, 2-5 words, <=32 chars, cleaned by `toThumbnailTexts`) shown as chips. Top/bottom, 3 colors, shade, auto-shrink to <=3 lines, JPG download. Not sent to YouTube (custom thumbnails need `youtube.force-ssl` + verified channel).
- **Per-clip AI cache** (`clip_ai` table, PK job_id+kind `metadata|thumbnail`, pruned at 2x clip TTL): `cachedForClip()` in `ai.ts`. First "Suggest" reads the cache (0 tokens, also from another device), "Suggest again" sends `fresh: true`. Replies carry `cached`. Per-clip tasks share `clipContext()` (clip transcript + title, fenced) and `clipTask()` (45 s per provider, max 2 concurrent).

## Text on video: source credit + headline (2026-10-18)
- `ClipRequest.overlay` (`shared/overlay.ts` `ClipOverlay {source, headline}`, optional for old jobs; empty field = left out). News-clip style: "Source: YT/@handle" top right (Alignment 9), headline top centre (Alignment 8, upper case, `*word*` = yellow `HEADLINE_HIGHLIGHT`, `headlineParts()`).
- Own ASS file: `overlayAss()` -> `overlay.ass`, second `ass=overlay.ass` filter after `ass=subs.ass`, before `setpts`, clip branch only (thumbnail frames stay clean). Works without subtitles. Fixed sizes in `metrics()` shared with `overlayPreviewLayout()` (`YouTubePlayer` preview, cqh like subtitles; follow-faces badge moved to bottom right).
- Text is user-typed: `overlayText()` drops `{...}` blocks, `{}\`, line breaks; schema caps lengths (`OVERLAY_LIMITS`) + no control chars.
- `VideoInfo.channel` = yt-dlp `uploader_id` when it is an `@handle`, else `channel`; prefilled as source per video. Editor step "Text" (`OverlayEditor.svelte`) between Subtitles and Create. Picking a chapter/moment sets the headline to its title until the user types one (`headlineEdited`).
- Verified: unit tests + real libass render of both formats.

## Banner layout (Shorts, 2026-10-18)
- `ClipRequest.banner` (`shared/banner.ts`: `{ratio: 16:9|4:3|1:1|4:5, top, bottom}` hex gradient; absent = video fills the frame; ignored for landscape). Video box full width, centred (`bannerBox()`, even sizes), crop width = box ratio (`cropRatio()`), so the face-follow `x` expression (uses `ow`) is unchanged.
- `bannerFrame()` in `clip.ts`: crop -> scale to box -> `pad` onto 720x1280, then `gradients` (speed=0, `trim=end_frame=1`) cropped into top/bottom bands and `overlay`ed ON the video. Video must stay overlay's MAIN input: with the gradient as main the clip takes its 25 fps. A finished overlay input repeats its last frame. Still one encode; verified 60 fps in = 60 fps out, 720x1280. Thumbnail frames get the banner, not the text.
- With a banner the headline is bottom-aligned just above the box (`metrics().headlineAbove`, lines grow upwards). Preview: `YouTubePlayer` paints the gradient on the frame and puts the player in an inner box (`16/9 / cropRatio` wide). Controls in `FormatSelector` (Shorts).
- Needs ffmpeg >= 4.4 (`gradients` filter).

## Clip presets (2026-10-18)
- `ClipPreset` (`shared/types.ts`): format, autoFrame, speed, subtitles on/off, subtitle style + custom config, word animation/position, banner, source credit on/off. NOT range, crop position, delay, headline (per video). Subtitles on -> keeps the picked language, else the video's first transcript.
- SQLite `clip_presets` (PK email+name, key = `accountKey(c)`), `GET/PUT/DELETE /api/presets` (same name = replace, max `MAX_PRESETS` 20), validated by `clipPreset` zod on write AND read (stale rows skipped). Store `lib/presets.svelte.ts`, UI `ClipPresets.svelte`: apply list at top of the Format step, save/delete on the Create step.
- Verified: API with curl, editor with Playwright (AUTH=off) incl. banner preview and applying a preset.

## Step-by-step UI (2026-10-17)
- `Steps.svelte` = clickable step indicator. Editor (`App.svelte`, after a video loads): Range -> Format -> Subtitles -> Create (summary with Edit links + `ClipButton`); sticky bottom bar Previous / Next. Player stays visible on every step (all of them preview in it). `FormatSelector` has `part: "format" | "subtitles"`. `editorStep` resets per video.
- Editor steps now: Range -> Format -> Subtitles -> Text -> Create. Shared schema pieces (`speed`, `subtitleStyle`, `wordAnimation`, `wordPosition`, `banner`) are consts in `schema.ts`, reused by `clipRequest` and `clipPreset`.
- Clip page (`ClipDetail`): Result -> Caption (AI or upload on) -> Thumbnail -> Upload (upload on); inactive steps are HIDDEN, not unmounted, so typed captions and the picked thumbnail frame/text survive switching. Step resets when another clip opens.
- Verified with Playwright (chromium from `~/.cache/ms-playwright`, playwright-core installed in the scratchpad only) at 390x844 against an AUTH=off test server.

## Sharing a finished clip
- `shareClip()` / `clipUrl()` in `src/web/lib/clips.svelte.ts`; the Share button is in `MyClips.svelte`.
- Order: `navigator.share({files})` when `navigator.canShare` accepts the file (this is what reaches WhatsApp/Instagram/TikTok on Android and iOS) -> `navigator.share({url})` -> clipboard copy of the URL. `AbortError` (user closed the sheet) is not an error.
- Desktop browsers usually refuse file shares, so they land on the URL/clipboard path. The share sheet never posts to an account itself (only the explicit Upload to YouTube does), and the URL dies with the file after the 1 hour TTL. `/clips/*` needs a session, so a shared URL only opens for signed-in allowlisted accounts (file share is unaffected). Say that in the UI, do not imply direct posting.

## Security hardening (2026-10-12)
- `subtitleLang` rejects `all` (`schema.ts` `lang`): yt-dlp would fetch every machine translation -> 429 -> IP ban.
- Caption text from YouTube is uploader-controlled: `srtToAss` strips `{...}` so it can't inject ASS override tags.
- `secureHeaders()` on every response (nosniff, X-Frame-Options SAMEORIGIN, HSTS, COOP/CORP). Referrer-Policy is `strict-origin-when-cross-origin`, not Hono's `no-referrer`: the YouTube embed needs our origin. No CSP yet (YouTube iframe API + Google Fonts would need allowances).
- `db.ts` chmods the data dir to 700 at startup (sessions, emails, push subscriptions, clips), whatever the deploy umask.
- `clipper.service` is sandboxed (`ProtectSystem=strict`, `ReadWritePaths=/opt/clipper/data`, `ProtectHome=read-only`, `NoNewPrivileges`, `PrivateDevices`, `UMask=0077`, ...). `XDG_CACHE_HOME` points into data/ because home is read-only. No `MemoryDenyWriteExecute` (Bun JIT). Verified with `systemd-run --user`: yt-dlp, ffmpeg+fontconfig, OpenCV and outbound HTTPS work. PM2 deploys get none of this.
- Open (not done): per-user limits (`/api/video-info` concurrency, AI `fresh` reruns), raw yt-dlp/ffmpeg stderr in client errors, jobs not bound to the user who created them (UUID only).

## Secrets
- All config + secrets via env; Bun auto-loads `.env`. Only `.env.example` is tracked.
- `YOUTUBE_API_KEY` (trending) in `.env` only; restrict it to YouTube Data API v3 in Google Cloud.
- `SUMOPOD_API_KEY`, `CF_AI_TOKEN` (+ `CF_ACCOUNT_ID`) for AI in `.env` only. Never read `.env` while working — the server loads it.
- `VAPID_PRIVATE_KEY` (Web Push) in `.env` only; `make vapid-keys` writes it without printing. Rotating it breaks existing subscriptions.
- `GOOGLE_CLIENT_SECRET` in `.env` only. YouTube refresh tokens live in `data/clipper.db` (dir chmod 700), plaintext like the rest of the DB. `GOOGLE_CLIENT_ID`, `PUBLIC_URL`, `ALLOWED_EMAILS` also in `.env`.
- `TUNNEL_TOKEN` (Cloudflare Tunnel) lives in `.env.tunnel` (chmod 600, gitignored via `.env.*`), NOT `.env`: `clipper-tunnel.service` reads only that file, so cloudflared never holds app secrets and the app never holds the tunnel token. Bun does not auto-load `.env.tunnel`. `make check-env` fails if `TUNNEL_TOKEN` is still in `.env`.
  - `TUNNEL=existing` (make var, or `export TUNNEL=existing`): the host already runs a `cloudflared.service` (true on the prod box, 2026-10), so just add a public hostname -> `http://127.0.0.1:3000` to that tunnel; no `.env.tunnel`, `service-install` skips `clipper-tunnel`. Never add this host as a second connector of a tunnel whose other connectors live on another machine: connectors are replicas, requests would 502 at random. No cloudflared config/credentials JSON in repo.
- `.gitignore` blocks `.env*` (except example), `*.pem`, `*.key`, `.cloudflared/`, `deploy/*.json`.

## Commands (Makefile)
```bash
make install      # bun install
make install-deps # server deps: ffmpeg (apt) + yt-dlp, deno, bun release binaries -> ~/.local/bin, SHA-256 checked; re-run = update yt-dlp/deno
make install-autoframe  # install-deps + .venv-face with opencv-python-headless, appends FACE_PYTHON to .env
make dev          # API (bun --watch :3000) + Vite (proxies /api, /clips)
make check        # svelte-check + tsc (TS pinned ~6: svelte-check lacks TS 7 support)
make test         # bun test
make compile      # scripts/compile.sh: dist/web + dist/clipper single binary (--target=bun-linux-x64-baseline: i3-2120 has no AVX2), same BUILD_ID in both
make check-env    # production .env sanity (sign-in keys, https PUBLIC_URL, no AUTH=off, TUNNEL_TOKEN only in .env.tunnel), never prints values; ENV_FILE= to test other files
make vapid-keys   # Web Push keys → .env
make service-install  # systemd: clipper + clipper-tunnel (edit User/paths in deploy/*.service first)
make tunnel       # foreground tunnel using TUNNEL_TOKEN from .env.tunnel
```

## Build ID (2026-10-17)
- `scripts/compile.sh` sets one `BUILD_ID` (git sha + timestamp) for the page (Vite `define`) and the binary (`bun --define __BUILD_ID__`); read via `src/shared/build.ts` ("dev" otherwise). `/api/features.build`; `App.svelte` shows a warning when they differ (a server without `build` counts as older).
- Why: routes are baked into `dist/clipper`, the page is read from `dist/web` on disk. A binary that failed to build or wasn't restarted served the new page with old routes: `/api/framing` 404 and `wordAnimation` silently stripped by the old zod schema (clip had plain subtitles) looked like "feature doesn't work" for a whole day.

## Perf notes (target PC)
- i3-2120: libx264 `veryfast` default (`FFMPEG_PRESET`). One job at a time.
- Frontend bundle ~29 KB gzip JS (was React/Next).
- `make deploy-pm2` runs check-deps + check-env + check + test before compiling, so a bad .env never reaches a PM2 restart loop. `make clean` keeps `data/clipper.db` (sessions, queued jobs, paid-for AI cache).
- `README.md` = user-facing setup/deploy doc; keep it in sync when env keys or make targets change.
