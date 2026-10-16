import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ClipRequest, JobView } from "$shared/types";
import { formatTime } from "$shared/youtube";
import { processClip } from "./clip";
import { config } from "./config";
import { db } from "./db";
import { sendPush } from "./push";
import { pruneAiCache } from "./ai";
import { pruneSessions } from "./auth";

/**
 * Job queue persisted in SQLite: queued jobs survive restarts, and a job that was
 * mid-processing during a crash is re-queued. Live updates fan out to SSE watchers.
 */

interface JobRow {
  id: string;
  status: JobView["status"];
  progress: string;
  error: string | null;
  outputPath: string | null;
  warnings: string | null; // JSON string[]
}

const q = {
  insert: db.query(
    "INSERT INTO jobs (id, req, push, status, progress, created_at) VALUES ($id, $req, $push, 'queued', 'Queued for processing', $createdAt)"
  ),
  get: db.query<JobRow, { id: string }>(
    "SELECT id, status, progress, error, output_path AS outputPath, warnings FROM jobs WHERE id = $id"
  ),
  next: db.query<{ id: string; req: string; push: string | null }, []>(
    "SELECT id, req, push FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1"
  ),
  finished: db.query<{ req: string; outputPath: string }, { id: string }>(
    "SELECT req, output_path AS outputPath FROM jobs WHERE id = $id AND status = 'done' AND output_path IS NOT NULL"
  ),
  queued: db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'"),
  save: db.query(
    "UPDATE jobs SET status = $status, progress = $progress, error = $error, output_path = $outputPath, warnings = $warnings WHERE id = $id"
  ),
  requeueInterrupted: db.query(
    "UPDATE jobs SET status = 'queued', progress = 'Queued for processing (server restarted)' WHERE status = 'processing'"
  ),
  expire: db.query("DELETE FROM jobs WHERE status IN ('done', 'error') AND created_at < $cutoff"),
};

const watchers = new Map<string, Set<(job: JobView) => void>>();
let active = 0;

const toView = ({ id, status, progress, error, outputPath, warnings }: JobRow): JobView => ({
  id,
  status,
  progress,
  ...(error && { error }),
  ...(outputPath && { outputPath }),
  ...(warnings && { warnings: JSON.parse(warnings) }),
});

export const isFinal = (job: JobView) => job.status === "done" || job.status === "error";

export function enqueue(req: ClipRequest, push?: object): JobView | null {
  if (q.queued.get()!.n >= config.maxQueue) return null;
  const id = crypto.randomUUID();
  q.insert.run({ id, req: JSON.stringify(req), push: push ? JSON.stringify(push) : null, createdAt: Date.now() });
  pump();
  return getJob(id);
}

export function getJob(id: string): JobView | null {
  const row = q.get.get({ id });
  return row ? toView(row) : null;
}

/** Request + output file of a finished clip, null while running, failed or expired. */
export function finishedClip(id: string): { req: ClipRequest; outputPath: string } | null {
  const row = q.finished.get({ id });
  return row ? { req: JSON.parse(row.req), outputPath: join(config.clipsDir, row.outputPath) } : null;
}

/** Subscribe to a job's updates; returns the unsubscribe function. */
export function watchJob(id: string, fn: (job: JobView) => void): () => void {
  let set = watchers.get(id);
  if (!set) watchers.set(id, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) watchers.delete(id);
  };
}

function save(job: JobView) {
  q.save.run({
    id: job.id,
    status: job.status,
    progress: job.progress,
    error: job.error ?? null,
    outputPath: job.outputPath ?? null,
    warnings: job.warnings ? JSON.stringify(job.warnings) : null,
  });
  watchers.get(job.id)?.forEach((fn) => fn({ ...job }));
}

function pump() {
  while (active < config.concurrency) {
    const row = q.next.get();
    if (!row) return;
    const job: JobView = { id: row.id, status: "processing", progress: "Starting..." };
    save(job); // claim before going async so the next loop iteration skips it
    active++;
    runJob(job, JSON.parse(row.req), row.push).finally(() => {
      active--;
      pump();
    });
  }
}

async function runJob(job: JobView, req: ClipRequest, push: string | null) {
  const started = Date.now();
  try {
    job.outputPath = await processClip(
      job.id,
      req,
      (msg) => {
        job.progress = msg;
        save(job);
      },
      (msg) => {
        job.warnings = [...(job.warnings ?? []), msg];
        save(job);
      }
    );
    job.status = "done";
    job.progress = "Clip ready for download";
    save(job);
    console.log(`[job] ${job.id} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (err) {
    job.status = "error";
    job.error = err instanceof Error ? err.message : "Processing failed";
    save(job);
    console.error(`[job] ${job.id} failed: ${job.error}`);
  }

  if (push) {
    const range = `${formatTime(req.startTime)}–${formatTime(req.endTime)}${req.format === "shorts" ? " Shorts" : ""}`;
    await sendPush(push, {
      title: job.status === "done" ? "Clip ready" : "Clip failed",
      body: job.status === "done" ? `Clip ${range} is ready to download` : `Clip ${range}: ${job.error}`,
      url: "/",
    });
  }
}

/** Drop expired jobs, clips and subtitle caches. */
async function cleanup() {
  q.expire.run({ cutoff: Date.now() - config.clipTtlMs });
  pruneAiCache();
  pruneSessions();
  await removeOlderThan(config.clipsDir, config.clipTtlMs);
  await removeOlderThan(config.subsDir, config.subsTtlMs);
}

async function removeOlderThan(dir: string, ttlMs: number) {
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const { mtimeMs } = await stat(path);
    if (Date.now() - mtimeMs > ttlMs) await rm(path, { recursive: true, force: true });
  }
}

export async function initJobs() {
  // Work dirs of interrupted jobs are useless; those jobs restart from scratch.
  await rm(config.workDir, { recursive: true, force: true });
  await Promise.all(
    [config.clipsDir, config.subsDir, config.workDir].map((d) => mkdir(d, { recursive: true }))
  );
  q.requeueInterrupted.run();
  pump();
  setInterval(() => cleanup().catch((e) => console.error("[cleanup]", e)), 10 * 60 * 1000);
}
