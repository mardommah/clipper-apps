"use client";

import { useState, useCallback } from "react";
import { extractVideoId } from "@/lib/youtube";
import YouTubePlayer from "@/components/YouTubePlayer";
import TimeRangeSelector from "@/components/TimeRangeSelector";
import ClipButton from "@/components/ClipButton";

export default function Home() {
  const [url, setUrl] = useState("");
  const [videoId, setVideoId] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [error, setError] = useState("");

  const handleLoadVideo = () => {
    setError("");
    const id = extractVideoId(url);
    if (!id) {
      setError("Invalid YouTube URL. Please enter a valid YouTube video link.");
      return;
    }
    setVideoId(id);
    setStartTime(0);
    setEndTime(0);
    setCurrentTime(0);
    setDuration(0);
  };

  const handleReady = useCallback((dur: number) => {
    setDuration(dur);
    setEndTime(dur);
  }, []);

  const handleTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time);
  }, []);

  return (
    <main className="max-w-4xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-4xl font-bold mb-2">
          <span className="text-red-500">YouTube</span> Clipper
        </h1>
        <p className="text-gray-400">
          Clip and download segments from YouTube videos
        </p>
      </div>

      {/* URL Input */}
      <div className="bg-gray-900 rounded-2xl p-6 mb-6">
        <label className="block text-sm text-gray-400 mb-2">YouTube Video URL</label>
        <div className="flex gap-3">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLoadVideo()}
            placeholder="https://www.youtube.com/watch?v=..."
            className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none transition-colors"
          />
          <button
            onClick={handleLoadVideo}
            className="px-6 py-3 bg-red-600 hover:bg-red-500 rounded-xl font-semibold transition-colors whitespace-nowrap"
          >
            Load Video
          </button>
        </div>
        {error && (
          <p className="mt-2 text-sm text-red-400">{error}</p>
        )}
      </div>

      {/* Video Player */}
      {videoId && (
        <div className="space-y-6">
          <div className="bg-gray-900 rounded-2xl p-6">
            <YouTubePlayer
              videoId={videoId}
              startTime={startTime}
              endTime={endTime}
              onReady={handleReady}
              onTimeUpdate={handleTimeUpdate}
            />
          </div>

          {/* Time Range Selector */}
          {duration > 0 && (
            <div className="bg-gray-900 rounded-2xl p-6">
              <h2 className="text-lg font-semibold mb-4">Select Clip Range</h2>
              <TimeRangeSelector
                startTime={startTime}
                endTime={endTime}
                duration={duration}
                currentTime={currentTime}
                onStartTimeChange={setStartTime}
                onEndTimeChange={setEndTime}
              />
            </div>
          )}

          {/* Clip Button */}
          {duration > 0 && (
            <div className="bg-gray-900 rounded-2xl p-6">
              <ClipButton
                videoId={videoId}
                startTime={startTime}
                endTime={endTime}
              />
            </div>
          )}
        </div>
      )}

      {/* Footer */}
      <footer className="mt-12 text-center text-sm text-gray-600">
        <p>YouTube Clipper - For personal use only</p>
      </footer>
    </main>
  );
}
