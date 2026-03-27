"use client";

import { useState, useRef, useCallback } from "react";
import { formatTime } from "@/lib/youtube";
import type { SubtitleStyle } from "@/lib/subtitle-styles";
import type { VideoFormat, SubtitleOption } from "./FormatSelector";

interface ClipButtonProps {
  videoId: string;
  startTime: number;
  endTime: number;
  format: VideoFormat;
  subtitleLang: SubtitleOption;
  subtitleStyle: SubtitleStyle;
}

type ClipStatus = "idle" | "processing" | "done" | "error";

export default function ClipButton({
  videoId,
  startTime,
  endTime,
  format,
  subtitleLang,
  subtitleStyle,
}: ClipButtonProps) {
  const [status, setStatus] = useState<ClipStatus>("idle");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const triggerDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const suffix = format === "shorts" ? "_shorts" : "";
    a.download = `clip_${videoId}_${Math.floor(startTime)}-${Math.floor(endTime)}${suffix}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClip = async () => {
    setStatus("processing");
    setProgress("Submitting clip request...");
    setError("");
    stopPolling();

    try {
      const res = await fetch("/api/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId, startTime, endTime, format, subtitleLang, subtitleStyle }),
      });

      const contentType = res.headers.get("content-type") || "";

      // Direct mode: API returns the video file directly
      if (contentType.includes("video/")) {
        setProgress("Downloading clip...");
        const blob = await res.blob();
        triggerDownload(blob);
        setStatus("done");
        setProgress("Clip downloaded!");
        return;
      }

      // Queue mode: API returns job info, poll for status
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to submit clip job");
      }

      if (data.mode === "queue" && data.jobId) {
        setProgress("Queued for processing...");

        pollRef.current = setInterval(async () => {
          try {
            const statusRes = await fetch(`/api/job?id=${data.jobId}`);
            if (!statusRes.ok) return;

            const job = await statusRes.json();
            setProgress(job.progress || "Processing...");

            if (job.status === "done" && job.outputPath) {
              stopPolling();

              const downloadUrl = `/clips/${job.outputPath}`;
              const a = document.createElement("a");
              a.href = downloadUrl;
              const suffix = format === "shorts" ? "_shorts" : "";
              a.download = `clip_${videoId}_${Math.floor(startTime)}-${Math.floor(endTime)}${suffix}.mp4`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);

              setStatus("done");
              setProgress("Clip downloaded!");
            } else if (job.status === "error") {
              stopPolling();
              setStatus("error");
              setError(job.error || "Processing failed");
            }
          } catch {
            // Polling error, will retry
          }
        }, 2000);
      }
    } catch (err) {
      stopPolling();
      setStatus("error");
      setError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const formatLabel = format === "shorts" ? "Shorts" : "Landscape";
  const subLabel = subtitleLang !== "none" ? " + Subs" : "";

  return (
    <div className="space-y-3">
      <button
        onClick={handleClip}
        disabled={status === "processing" || endTime <= startTime}
        className="w-full py-3 px-6 rounded-xl font-semibold text-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed bg-blue-600 hover:bg-blue-500 active:bg-blue-700"
      >
        {status === "processing" ? (
          <span className="flex items-center justify-center gap-2">
            <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Processing...
          </span>
        ) : (
          `Clip ${formatLabel}${subLabel} (${formatTime(startTime)} - ${formatTime(endTime)})`
        )}
      </button>

      {progress && status === "processing" && (
        <p className="text-sm text-blue-400 text-center">{progress}</p>
      )}
      {status === "done" && (
        <p className="text-sm text-green-400 text-center">{progress}</p>
      )}
      {status === "error" && (
        <p className="text-sm text-red-400 text-center">{error}</p>
      )}
    </div>
  );
}
