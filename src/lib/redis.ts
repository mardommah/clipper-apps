import Redis from "ioredis";

let redis: Redis | null = null;

export function getRedis(): Redis {
  if (!redis) {
    redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        return Math.min(times * 200, 2000);
      },
    });
  }
  return redis;
}

export interface ClipJob {
  id: string;
  videoId: string;
  startTime: number;
  endTime: number;
  format: "landscape" | "shorts";
  subtitleLang: string;
  subtitleStyle: string;
  status: "queued" | "processing" | "done" | "error";
  progress: string;
  error?: string;
  outputPath?: string;
  createdAt: number;
}

const JOB_PREFIX = "clip:job:";
const JOB_QUEUE = "clip:queue";
const JOB_TTL = 3600; // 1 hour

export async function createJob(
  job: Omit<ClipJob, "status" | "progress" | "createdAt">
): Promise<ClipJob> {
  const r = getRedis();
  const fullJob: ClipJob = {
    ...job,
    status: "queued",
    progress: "Queued for processing",
    createdAt: Date.now(),
  };

  await r.set(`${JOB_PREFIX}${job.id}`, JSON.stringify(fullJob), "EX", JOB_TTL);
  await r.lpush(JOB_QUEUE, job.id);

  return fullJob;
}

export async function getJob(id: string): Promise<ClipJob | null> {
  const r = getRedis();
  const data = await r.get(`${JOB_PREFIX}${id}`);
  return data ? JSON.parse(data) : null;
}

export async function updateJob(
  id: string,
  updates: Partial<ClipJob>
): Promise<void> {
  const r = getRedis();
  const existing = await getJob(id);
  if (!existing) return;

  const updated = { ...existing, ...updates };
  await r.set(`${JOB_PREFIX}${id}`, JSON.stringify(updated), "EX", JOB_TTL);
}

export async function popJob(): Promise<string | null> {
  const r = getRedis();
  const result = await r.brpop(JOB_QUEUE, 5);
  return result ? result[1] : null;
}
