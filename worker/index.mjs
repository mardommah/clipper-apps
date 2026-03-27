import Redis from "ioredis";
import { execSync, exec } from "child_process";
import { promisify } from "util";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  readdirSync,
  existsSync,
} from "fs";
import { join } from "path";
import { randomUUID } from "crypto";

const execAsync = promisify(exec);

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const CLIPS_DIR = process.env.CLIPS_DIR || "/data/clips";
const CONCURRENCY = parseInt(process.env.CONCURRENCY || "2", 10);
const JOB_PREFIX = "clip:job:";
const JOB_QUEUE = "clip:queue";
const JOB_TTL = 3600;

// Ensure clips directory exists
mkdirSync(CLIPS_DIR, { recursive: true });

function createRedis() {
  return new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    retryStrategy(times) {
      return Math.min(times * 200, 5000);
    },
  });
}

const redis = createRedis();

async function getJob(id) {
  const data = await redis.get(`${JOB_PREFIX}${id}`);
  return data ? JSON.parse(data) : null;
}

async function updateJob(id, updates) {
  const existing = await getJob(id);
  if (!existing) return;
  const updated = { ...existing, ...updates };
  await redis.set(`${JOB_PREFIX}${id}`, JSON.stringify(updated), "EX", JOB_TTL);
}

async function processJob(jobId) {
  const job = await getJob(jobId);
  if (!job) {
    console.error(`Job ${jobId} not found`);
    return;
  }

  console.log(`[WORKER] Processing job ${jobId}: ${job.videoId} (${job.startTime}-${job.endTime})`);

  const workDir = join("/tmp/clips", `work_${randomUUID()}`);
  const rawFile = join(workDir, "raw.mp4");
  const subtitleFile = join(workDir, "subs.srt");
  const outputFile = join(CLIPS_DIR, `${jobId}.mp4`);
  const url = `https://www.youtube.com/watch?v=${job.videoId}`;

  try {
    mkdirSync(workDir, { recursive: true });

    await updateJob(jobId, { status: "processing", progress: "Downloading video segment..." });

    // Step 1: Download clip
    const downloadCmd = [
      "yt-dlp",
      `--download-sections "*${job.startTime}-${job.endTime}"`,
      `-f "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best"`,
      "--merge-output-format mp4",
      "--force-keyframes-at-cuts",
      `-o "${rawFile}"`,
      `"${url}"`,
    ].join(" ");

    await execAsync(downloadCmd, { timeout: 180000 });

    // Step 2: Download subtitles if requested
    let hasSubtitle = false;
    if (job.subtitleLang && job.subtitleLang !== "none") {
      await updateJob(jobId, { progress: "Downloading subtitles..." });

      try {
        const subCmd = [
          "yt-dlp",
          "--skip-download",
          "--write-sub --write-auto-sub",
          `--sub-lang "${job.subtitleLang}"`,
          "--sub-format srt",
          "--convert-subs srt",
          `-o "${join(workDir, "subs")}"`,
          `"${url}"`,
        ].join(" ");

        await execAsync(subCmd, { timeout: 30000 });

        const files = readdirSync(workDir);
        const srtFile = files.find((f) => f.endsWith(".srt"));
        if (srtFile) {
          const srtPath = join(workDir, srtFile);
          if (srtPath !== subtitleFile) {
            execSync(`mv "${srtPath}" "${subtitleFile}"`);
          }

          const srtContent = readFileSync(subtitleFile, "utf-8");
          const adjusted = adjustSubtitleTiming(srtContent, job.startTime);
          writeFileSync(subtitleFile, adjusted, "utf-8");
          hasSubtitle = true;
        }
      } catch (err) {
        console.warn(`[WORKER] Subtitle download failed: ${err.message}`);
      }
    }

    // Step 3: Process with ffmpeg
    await updateJob(jobId, { progress: "Processing video..." });

    const filters = [];

    if (job.format === "shorts") {
      filters.push("crop=ih*9/16:ih:(iw-ih*9/16)/2:0");
      filters.push("scale=1080:1920");
    }

    if (hasSubtitle) {
      const escapedSubPath = subtitleFile.replace(/'/g, "'\\''").replace(/:/g, "\\:");
      const fontSize = job.format === "shorts" ? 24 : 20;
      const marginV = job.format === "shorts" ? 80 : 40;
      filters.push(
        `subtitles='${escapedSubPath}':force_style='FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,MarginV=${marginV},Alignment=2,FontName=Arial'`
      );
    }

    if (filters.length > 0) {
      const filterStr = filters.join(",");
      const ffmpegCmd = [
        "ffmpeg -y",
        `-i "${rawFile}"`,
        `-vf "${filterStr}"`,
        "-c:v libx264 -preset fast -crf 23",
        "-c:a aac -b:a 128k",
        "-movflags +faststart",
        `"${outputFile}"`,
      ].join(" ");

      await execAsync(ffmpegCmd, { timeout: 300000, maxBuffer: 50 * 1024 * 1024 });
    } else {
      execSync(`cp "${rawFile}" "${outputFile}"`);
    }

    await updateJob(jobId, {
      status: "done",
      progress: "Clip ready for download",
      outputPath: `${jobId}.mp4`,
    });

    console.log(`[WORKER] Job ${jobId} completed successfully`);
  } catch (err) {
    console.error(`[WORKER] Job ${jobId} failed:`, err.message);
    await updateJob(jobId, {
      status: "error",
      error: err.message || "Processing failed",
    });
  } finally {
    // Cleanup work directory
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }
}

// SRT timing helpers
function adjustSubtitleTiming(srt, offset) {
  const blocks = srt.trim().split(/\n\n+/);
  const adjusted = [];
  let index = 1;

  for (const block of blocks) {
    const lines = block.split("\n");
    const timeLine = lines.find((l) => l.includes("-->"));
    if (!timeLine) continue;

    const [startStr, endStr] = timeLine.split("-->");
    const start = parseSrtTime(startStr.trim()) - offset;
    const end = parseSrtTime(endStr.trim()) - offset;

    if (end <= 0) continue;
    const adjustedStart = Math.max(0, start);

    const textLines = lines.slice(lines.indexOf(timeLine) + 1);
    if (textLines.length === 0) continue;

    adjusted.push(
      `${index}\n${formatSrtTime(adjustedStart)} --> ${formatSrtTime(end)}\n${textLines.join("\n")}`
    );
    index++;
  }

  return adjusted.join("\n\n") + "\n";
}

function parseSrtTime(timeStr) {
  const match = timeStr.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return (
    parseInt(match[1]) * 3600 +
    parseInt(match[2]) * 60 +
    parseInt(match[3]) +
    parseInt(match[4]) / 1000
  );
}

function formatSrtTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

// --- Main worker loop ---
let activeJobs = 0;
let shuttingDown = false;

async function workerLoop() {
  console.log(`[WORKER] Started with concurrency=${CONCURRENCY}`);
  console.log(`[WORKER] Redis: ${REDIS_URL}`);
  console.log(`[WORKER] Clips dir: ${CLIPS_DIR}`);

  // Verify yt-dlp and ffmpeg
  try {
    const ytdlpVer = execSync("yt-dlp --version").toString().trim();
    const ffmpegVer = execSync("ffmpeg -version 2>&1 | head -1").toString().trim();
    console.log(`[WORKER] yt-dlp: ${ytdlpVer}`);
    console.log(`[WORKER] ffmpeg: ${ffmpegVer}`);
  } catch (err) {
    console.error("[WORKER] Missing yt-dlp or ffmpeg!", err.message);
    process.exit(1);
  }

  const listener = createRedis();

  while (!shuttingDown) {
    if (activeJobs >= CONCURRENCY) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }

    try {
      const result = await listener.brpop(JOB_QUEUE, 5);
      if (!result) continue;

      const jobId = result[1];
      activeJobs++;

      processJob(jobId)
        .catch((err) => console.error(`[WORKER] Unhandled error:`, err))
        .finally(() => {
          activeJobs--;
        });
    } catch (err) {
      if (!shuttingDown) {
        console.error("[WORKER] Queue error:", err.message);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  listener.disconnect();
}

// Graceful shutdown
function shutdown(signal) {
  console.log(`[WORKER] ${signal} received, shutting down gracefully...`);
  shuttingDown = true;

  const checkInterval = setInterval(() => {
    if (activeJobs === 0) {
      clearInterval(checkInterval);
      redis.disconnect();
      console.log("[WORKER] Shutdown complete");
      process.exit(0);
    }
  }, 500);

  // Force exit after 30s
  setTimeout(() => {
    console.error("[WORKER] Forced shutdown after timeout");
    process.exit(1);
  }, 30000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

workerLoop().catch((err) => {
  console.error("[WORKER] Fatal error:", err);
  process.exit(1);
});
