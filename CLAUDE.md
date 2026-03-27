# YouTube Clipper

## Stack
- Next.js 16 (App Router, standalone output)
- TypeScript, Tailwind CSS v4
- Redis (ioredis) for job queue
- yt-dlp + ffmpeg for video processing

## Architecture (Microservice / Docker)
- **web** - Next.js frontend + API (submits jobs to Redis)
- **worker** - Background video processor (yt-dlp + ffmpeg), picks jobs from Redis
- **redis** - Job queue & cache (brpop-based)
- **nginx** - Reverse proxy, serves processed clips from shared volume

## Key Patterns
- API `/api/clip` has dual mode: direct (local dev) vs queue (Docker w/ Redis)
- API `/api/job?id=` polls job status
- API `/api/video-info?videoId=` fetches chapters + subtitle languages via yt-dlp
- Subtitles: SRT downloaded → timing adjusted → converted to ASS with style → burned via ffmpeg `ass` filter
- Subtitle styles defined in `src/lib/subtitle-styles.ts` (classic, boxed, karaoke, popup, outline)
- Worker processes jobs with concurrency control, outputs to shared `/data/clips/` volume

## Deploy
```bash
cp .env.example .env
docker compose up -d --build
```

## Dev (local, tanpa Docker)
Butuh yt-dlp + ffmpeg installed. Redis TIDAK diperlukan (direct mode).
```bash
npm run dev
```
