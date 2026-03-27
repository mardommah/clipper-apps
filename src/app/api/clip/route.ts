import { NextRequest, NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import { readFile, unlink } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";

const execAsync = promisify(exec);

export async function POST(request: NextRequest) {
  const { videoId, startTime, endTime } = await request.json();

  if (!videoId || typeof startTime !== "number" || typeof endTime !== "number") {
    return NextResponse.json(
      { error: "Missing required fields: videoId, startTime, endTime" },
      { status: 400 }
    );
  }

  if (endTime <= startTime) {
    return NextResponse.json(
      { error: "End time must be greater than start time" },
      { status: 400 }
    );
  }

  const clipDuration = endTime - startTime;
  if (clipDuration > 600) {
    return NextResponse.json(
      { error: "Clip duration cannot exceed 10 minutes" },
      { status: 400 }
    );
  }

  const outputFile = join(tmpdir(), `clip_${randomUUID()}.mp4`);
  const url = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    // Use yt-dlp to download the specific segment
    const command = [
      "yt-dlp",
      `--download-sections "*${startTime}-${endTime}"`,
      '-f "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best"',
      "--merge-output-format mp4",
      "--force-keyframes-at-cuts",
      `-o "${outputFile}"`,
      `"${url}"`,
    ].join(" ");

    await execAsync(command, { timeout: 120000 });

    const fileBuffer = await readFile(outputFile);

    // Clean up temp file
    await unlink(outputFile).catch(() => {});

    return new NextResponse(fileBuffer, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="clip_${videoId}_${Math.floor(startTime)}-${Math.floor(endTime)}.mp4"`,
        "Content-Length": fileBuffer.length.toString(),
      },
    });
  } catch (error) {
    // Clean up on error
    await unlink(outputFile).catch(() => {});

    const message = error instanceof Error ? error.message : "Unknown error";

    if (message.includes("yt-dlp")) {
      return NextResponse.json(
        { error: "yt-dlp is not installed. Please install it: pip install yt-dlp" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { error: `Failed to clip video: ${message}` },
      { status: 500 }
    );
  }
}
