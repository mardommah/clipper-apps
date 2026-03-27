import { NextRequest, NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

export interface Chapter {
  title: string;
  startTime: number;
  endTime: number;
}

export interface VideoInfo {
  title: string;
  duration: number;
  chapters: Chapter[];
  hasSubtitles: boolean;
  subtitleLanguages: string[];
}

export async function GET(request: NextRequest) {
  const videoId = request.nextUrl.searchParams.get("videoId");

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    const { stdout } = await execAsync(
      `yt-dlp --dump-json --no-download "${url}"`,
      { timeout: 30000 }
    );

    const data = JSON.parse(stdout);

    const chapters: Chapter[] = (data.chapters || []).map(
      (ch: { title: string; start_time: number; end_time: number }) => ({
        title: ch.title,
        startTime: ch.start_time,
        endTime: ch.end_time,
      })
    );

    // Get available subtitle languages
    const subtitleLangs = Object.keys(data.subtitles || {});
    const autoSubLangs = Object.keys(data.automatic_captions || {});
    const allLangs = [...new Set([...subtitleLangs, ...autoSubLangs])];

    return NextResponse.json({
      title: data.title,
      duration: data.duration,
      chapters,
      hasSubtitles: allLangs.length > 0,
      subtitleLanguages: allLangs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Failed to get video info: ${message}` },
      { status: 500 }
    );
  }
}
