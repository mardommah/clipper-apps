"use client";

import { useState, useCallback } from "react";
import { extractVideoId } from "@/lib/youtube";
import type { SubtitleStyle } from "@/lib/subtitle-styles";
import YouTubePlayer from "@/components/YouTubePlayer";
import TimeRangeSelector from "@/components/TimeRangeSelector";
import ClipButton from "@/components/ClipButton";
import MomentsList from "@/components/MomentsList";
import FormatSelector from "@/components/FormatSelector";
import type { VideoFormat, SubtitleOption } from "@/components/FormatSelector";

interface Chapter {
  title: string;
  startTime: number;
  endTime: number;
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [duration, setDuration] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [error, setError] = useState("");

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [subtitleLanguages, setSubtitleLanguages] = useState<string[]>([]);
  const [format, setFormat] = useState<VideoFormat>("landscape");
  const [subtitleOption, setSubtitleOption] = useState<SubtitleOption>("none");
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>("karaoke");
  const [loadingInfo, setLoadingInfo] = useState(false);

  const handleLoadVideo = async () => {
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
    setChapters([]);
    setSubtitleLanguages([]);
    setSubtitleOption("none");

    setLoadingInfo(true);
    try {
      const res = await fetch(`/api/video-info?videoId=${id}`);
      if (res.ok) {
        const info = await res.json();
        setVideoTitle(info.title);
        setChapters(info.chapters || []);
        setSubtitleLanguages(info.subtitleLanguages || []);
      }
    } catch {
      // Non-critical
    } finally {
      setLoadingInfo(false);
    }
  };

  const handleReady = useCallback((dur: number) => {
    setDuration(dur);
    setEndTime(dur);
  }, []);

  const handleTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time);
  }, []);

  const handleSelectMoment = (start: number, end: number) => {
    setStartTime(start);
    setEndTime(end);
  };

  return (
    <main className="max-w-5xl mx-auto px-3 sm:px-4 py-6 sm:py-8 pb-safe">
      {/* Header */}
      <div className="text-center mb-6 sm:mb-8">
        <h1 className="text-3xl sm:text-4xl font-bold mb-2">
          <span className="text-red-500">YouTube</span> Clipper
        </h1>
        <p className="text-gray-400">
          Clip, subtitle, and convert YouTube videos to Shorts
        </p>
      </div>

      {/* URL Input */}
      <div className="bg-gray-900 rounded-2xl p-4 sm:p-6 mb-6">
        <label className="block text-sm text-gray-400 mb-2">YouTube Video URL</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLoadVideo()}
            placeholder="https://www.youtube.com/watch?v=..."
            className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white text-base placeholder-gray-500 focus:border-blue-500 focus:outline-none transition-colors"
          />
          <button
            onClick={handleLoadVideo}
            disabled={loadingInfo}
            className="px-6 py-3 bg-red-600 hover:bg-red-500 rounded-xl font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {loadingInfo ? "Loading..." : "Load Video"}
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
      </div>

      {/* Video Player + Moments */}
      {videoId && (
        <div className="space-y-6">
          {videoTitle && (
            <h2 className="text-lg font-semibold text-gray-200 truncate">{videoTitle}</h2>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Player */}
            <div className="lg:col-span-2 bg-gray-900 rounded-2xl p-3 sm:p-6">
              <YouTubePlayer
                videoId={videoId}
                startTime={startTime}
                endTime={endTime}
                onReady={handleReady}
                onTimeUpdate={handleTimeUpdate}
              />
            </div>

            {/* Moments / Chapters */}
            <div className="bg-gray-900 rounded-2xl p-4 sm:p-6">
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <svg className="w-5 h-5 text-yellow-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                Key Moments
              </h3>
              {loadingInfo ? (
                <div className="text-center text-gray-500 py-4">
                  <svg className="animate-spin h-6 w-6 mx-auto mb-2" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <p className="text-sm">Detecting moments...</p>
                </div>
              ) : (
                <MomentsList
                  chapters={chapters}
                  onSelectMoment={handleSelectMoment}
                />
              )}
            </div>
          </div>

          {/* Time Range Selector */}
          {duration > 0 && (
            <div className="bg-gray-900 rounded-2xl p-4 sm:p-6">
              <h3 className="text-lg font-semibold mb-4">Select Clip Range</h3>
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

          {/* Format & Subtitle Options */}
          {duration > 0 && (
            <div className="bg-gray-900 rounded-2xl p-4 sm:p-6">
              <h3 className="text-lg font-semibold mb-4">Output Settings</h3>
              <FormatSelector
                format={format}
                onFormatChange={setFormat}
                subtitleOption={subtitleOption}
                onSubtitleChange={setSubtitleOption}
                subtitleStyle={subtitleStyle}
                onSubtitleStyleChange={setSubtitleStyle}
                availableLanguages={subtitleLanguages}
              />
            </div>
          )}

          {/* Clip Button */}
          {duration > 0 && (
            <div className="bg-gray-900 rounded-2xl p-4 sm:p-6">
              <ClipButton
                videoId={videoId}
                startTime={startTime}
                endTime={endTime}
                format={format}
                subtitleLang={subtitleOption}
                subtitleStyle={subtitleStyle}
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
