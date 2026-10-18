import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";
import { config } from "./config";

mkdirSync(dirname(config.dbPath), { recursive: true });
// Data dir holds sessions, emails, push subscriptions and clips: owner only, whatever the umask.
chmodSync(dirname(config.dbPath), 0o700);

export const db = new Database(config.dbPath, { create: true, strict: true });
db.run("PRAGMA journal_mode = WAL");
db.run(`
  CREATE TABLE IF NOT EXISTS jobs (
    id          TEXT PRIMARY KEY,
    req         TEXT NOT NULL,     -- ClipRequest JSON
    push        TEXT,              -- PushSubscription JSON, optional
    status      TEXT NOT NULL,
    progress    TEXT NOT NULL,
    error       TEXT,
    output_path TEXT,
    created_at  INTEGER NOT NULL
  )
`);
db.run("CREATE INDEX IF NOT EXISTS jobs_status_created ON jobs (status, created_at)");
// Added 2026-10-16 (JSON string[]). SQLite has no ADD COLUMN IF NOT EXISTS: check first.
if (!db.query<{ name: string }, []>("PRAGMA table_info(jobs)").all().some((c) => c.name === "warnings"))
  db.run("ALTER TABLE jobs ADD COLUMN warnings TEXT");

// Google sign-in sessions. Only the SHA-256 of the cookie token is stored.
db.run(`
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    email      TEXT NOT NULL,
    name       TEXT NOT NULL,
    picture    TEXT,
    expires_at INTEGER NOT NULL
  )
`);

// Per-account settings (saved custom subtitle style). Key = session email, "local" when AUTH=off.
db.run(`
  CREATE TABLE IF NOT EXISTS user_settings (
    email           TEXT PRIMARY KEY,
    custom_subtitle TEXT NOT NULL,   -- CustomSubtitleConfig JSON, validated on write
    updated_at      INTEGER NOT NULL
  )
`);

// Saved clip presets (ClipPreset JSON, validated on write and read). Key as user_settings.
db.run(`
  CREATE TABLE IF NOT EXISTS clip_presets (
    email      TEXT NOT NULL,
    name       TEXT NOT NULL,
    config     TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (email, name)
  )
`);

// AI results outlive the 6h subtitle cache: re-analysing a video must not cost tokens again.
db.run(`
  CREATE TABLE IF NOT EXISTS ai_moments (
    video_id   TEXT NOT NULL,
    lang       TEXT NOT NULL,
    mode       TEXT NOT NULL,       -- 'short' | 'long' (different clip lengths requested)
    provider   TEXT NOT NULL,
    model      TEXT NOT NULL,
    moments    TEXT NOT NULL,       -- ViralMoment[] JSON
    created_at INTEGER NOT NULL,
    PRIMARY KEY (video_id, lang, mode)
  )
`);

// AI text for one finished clip (title/description, thumbnail text): the first suggestion is reused,
// only an explicit "Suggest again" spends tokens. Lives as long as the clip (pruned in cleanup).
db.run(`
  CREATE TABLE IF NOT EXISTS clip_ai (
    job_id     TEXT NOT NULL,
    kind       TEXT NOT NULL,       -- 'metadata' | 'thumbnail'
    reply      TEXT NOT NULL,       -- JSON as returned to the client
    created_at INTEGER NOT NULL,
    PRIMARY KEY (job_id, kind)
  )
`);

// YouTube upload: one OAuth refresh token per account (youtube.upload scope only). Key as user_settings.
db.run(`
  CREATE TABLE IF NOT EXISTS youtube_tokens (
    email         TEXT PRIMARY KEY,
    refresh_token TEXT NOT NULL,
    updated_at    INTEGER NOT NULL
  )
`);
