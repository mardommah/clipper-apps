import { exec } from "child_process";
import { promisify } from "util";
import { readFile, writeFile, unlink, readdir, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import { srtToAss, type SubtitleStyle } from "./subtitle-styles";

const execAsync = promisify(exec);

interface ClipOptions {
  videoId: string;
  startTime: number;
  endTime: number;
  format: "landscape" | "shorts";
  subtitleLang: string;
  subtitleStyle: SubtitleStyle;
}

export async function processClipDirect(options: ClipOptions): Promise<Buffer> {
  const { videoId, startTime, endTime, format, subtitleLang, subtitleStyle } = options;
  const workDir = join(tmpdir(), `clipper_${randomUUID()}`);
  const rawFile = join(workDir, "raw.mp4");
  const assFile = join(workDir, "subs.ass");
  const outputFile = join(workDir, "output.mp4");
  const url = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    await mkdir(workDir, { recursive: true });

    // Step 1: Download clip segment
    const downloadCmd = [
      "yt-dlp",
      `--download-sections "*${startTime}-${endTime}"`,
      `-f "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best"`,
      "--merge-output-format mp4",
      "--force-keyframes-at-cuts",
      `-o "${rawFile}"`,
      `"${url}"`,
    ].join(" ");

    await execAsync(downloadCmd, { timeout: 180000 });

    // Step 2: Download subtitles if requested
    let hasSubtitle = false;
    if (subtitleLang && subtitleLang !== "none") {
      try {
        const subCmd = [
          "yt-dlp",
          "--skip-download",
          "--write-sub --write-auto-sub",
          `--sub-lang "${subtitleLang}"`,
          "--sub-format srt",
          "--convert-subs srt",
          `-o "${join(workDir, "subs")}"`,
          `"${url}"`,
        ].join(" ");

        await execAsync(subCmd, { timeout: 30000 });

        const files = await readdir(workDir);
        const srtFile = files.find((f) => f.endsWith(".srt"));
        if (srtFile) {
          const srtPath = join(workDir, srtFile);
          const srtContent = await readFile(srtPath, "utf-8");

          // Adjust timing and convert to styled ASS
          const adjusted = adjustSubtitleTiming(srtContent, startTime);
          const isShorts = format === "shorts";
          const assContent = srtToAss(adjusted, subtitleStyle, isShorts);
          await writeFile(assFile, assContent, "utf-8");

          // Remove original SRT
          await unlink(srtPath).catch(() => {});
          hasSubtitle = true;
        }
      } catch {
        // Continue without subtitles
      }
    }

    // Step 3: Process with ffmpeg
    const filters: string[] = [];

    if (format === "shorts") {
      filters.push("crop=ih*9/16:ih:(iw-ih*9/16)/2:0");
      filters.push("scale=1080:1920");
    }

    if (hasSubtitle) {
      const escapedPath = assFile.replace(/'/g, "'\\''").replace(/:/g, "\\:");
      filters.push(`ass='${escapedPath}'`);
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
      await execAsync(`cp "${rawFile}" "${outputFile}"`);
    }

    const fileBuffer = await readFile(outputFile);
    return fileBuffer;
  } finally {
    await execAsync(`rm -rf "${workDir}"`).catch(() => {});
  }
}

function adjustSubtitleTiming(srt: string, offset: number): string {
  const blocks = srt.trim().split(/\n\n+/);
  const adjusted: string[] = [];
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

function parseSrtTime(timeStr: string): number {
  const match = timeStr.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return (
    parseInt(match[1]) * 3600 +
    parseInt(match[2]) * 60 +
    parseInt(match[3]) +
    parseInt(match[4]) / 1000
  );
}

function formatSrtTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}
