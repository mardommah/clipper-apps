import { NextRequest, NextResponse } from "next/server";
import { processClipDirect } from "@/lib/process-clip";

const USE_QUEUE = !!process.env.REDIS_URL;

export async function POST(request: NextRequest) {
  const { videoId, startTime, endTime, format = "landscape", subtitleLang = "none", subtitleStyle = "karaoke" } =
    await request.json();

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

  if (endTime - startTime > 600) {
    return NextResponse.json(
      { error: "Clip duration cannot exceed 10 minutes" },
      { status: 400 }
    );
  }

  // Queue mode (Docker with Redis + Worker)
  if (USE_QUEUE) {
    try {
      const { v4: uuidv4 } = await import("uuid");
      const { createJob } = await import("@/lib/redis");

      const jobId = uuidv4();
      const job = await createJob({
        id: jobId,
        videoId,
        startTime,
        endTime,
        format,
        subtitleLang,
        subtitleStyle,
      });

      return NextResponse.json({ mode: "queue", jobId: job.id, status: job.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return NextResponse.json(
        { error: `Failed to create clip job: ${message}` },
        { status: 500 }
      );
    }
  }

  // Direct mode (local dev, no Redis)
  try {
    const fileBuffer = await processClipDirect({
      videoId,
      startTime,
      endTime,
      format,
      subtitleLang,
      subtitleStyle,
    });

    const suffix = format === "shorts" ? "_shorts" : "";
    const filename = `clip_${videoId}_${Math.floor(startTime)}-${Math.floor(endTime)}${suffix}.mp4`;

    return new NextResponse(new Uint8Array(fileBuffer), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": fileBuffer.length.toString(),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Failed to clip video: ${message}` },
      { status: 500 }
    );
  }
}
