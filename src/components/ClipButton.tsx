"use client";

import { useState } from "react";
import { formatTime } from "@/lib/youtube";

interface ClipButtonProps {
  videoId: string;
  startTime: number;
  endTime: number;
}

type ClipStatus = "idle" | "processing" | "done" | "error";

export default function ClipButton({ videoId, startTime, endTime }: ClipButtonProps) {
  const [status, setStatus] = useState<ClipStatus>("idle");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");

  const handleClip = async () => {
    setStatus("processing");
    setProgress("Starting clip process...");
    setError("");

    try {
      const res = await fetch("/api/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId, startTime, endTime }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to clip video");
      }

      setProgress("Downloading clip...");

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `clip_${videoId}_${Math.floor(startTime)}-${Math.floor(endTime)}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setStatus("done");
      setProgress("Clip downloaded!");
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Unknown error");
    }
  };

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
          `Clip & Download (${formatTime(startTime)} - ${formatTime(endTime)})`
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
