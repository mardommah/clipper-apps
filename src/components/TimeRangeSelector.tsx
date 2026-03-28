"use client";

import { formatTime, parseTime } from "@/lib/youtube";

interface TimeRangeSelectorProps {
  startTime: number;
  endTime: number;
  duration: number;
  currentTime: number;
  onStartTimeChange: (time: number) => void;
  onEndTimeChange: (time: number) => void;
}

export default function TimeRangeSelector({
  startTime,
  endTime,
  duration,
  currentTime,
  onStartTimeChange,
  onEndTimeChange,
}: TimeRangeSelectorProps) {
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const startPercent = duration > 0 ? (startTime / duration) * 100 : 0;
  const endPercent = duration > 0 ? (endTime / duration) * 100 : 100;

  return (
    <div className="space-y-4">
      {/* Visual timeline */}
      <div className="relative h-12 bg-gray-800 rounded-lg overflow-hidden">
        {/* Selected range highlight */}
        <div
          className="absolute h-full bg-blue-500/30 border-x-2 border-blue-500"
          style={{
            left: `${startPercent}%`,
            width: `${endPercent - startPercent}%`,
          }}
        />
        {/* Current time indicator */}
        <div
          className="absolute h-full w-0.5 bg-red-500 z-10"
          style={{ left: `${progressPercent}%` }}
        />
        {/* Time labels */}
        <div className="absolute inset-0 flex items-center justify-between px-3 text-xs text-gray-400">
          <span>{formatTime(startTime)}</span>
          <span className="text-red-400 font-mono">{formatTime(currentTime)}</span>
          <span>{formatTime(endTime)}</span>
        </div>
      </div>

      {/* Range sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm text-gray-400 mb-1">Start Time</label>
          <div className="flex gap-2 items-center">
            <input
              type="text"
              value={formatTime(startTime)}
              onChange={(e) => {
                const t = parseTime(e.target.value);
                if (t < endTime) onStartTimeChange(t);
              }}
              className="w-20 sm:w-24 bg-gray-800 border border-gray-700 rounded px-2 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none"
              placeholder="0:00"
            />
            <input
              type="range"
              min={0}
              max={duration}
              step={1}
              value={startTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                if (t < endTime) onStartTimeChange(t);
              }}
              className="flex-1 accent-blue-500 h-8"
            />
          </div>
        </div>
        <div>
          <label className="block text-sm text-gray-400 mb-1">End Time</label>
          <div className="flex gap-2 items-center">
            <input
              type="text"
              value={formatTime(endTime)}
              onChange={(e) => {
                const t = parseTime(e.target.value);
                if (t > startTime && t <= duration) onEndTimeChange(t);
              }}
              className="w-20 sm:w-24 bg-gray-800 border border-gray-700 rounded px-2 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none"
              placeholder="0:00"
            />
            <input
              type="range"
              min={0}
              max={duration}
              step={1}
              value={endTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                if (t > startTime) onEndTimeChange(t);
              }}
              className="flex-1 accent-blue-500 h-8"
            />
          </div>
        </div>
      </div>

      {/* Clip duration info */}
      <div className="text-center text-sm text-gray-400">
        Clip duration: <span className="text-white font-mono">{formatTime(endTime - startTime)}</span>
        {endTime - startTime > 600 && (
          <span className="text-yellow-400 ml-2">(max recommended: 10 min)</span>
        )}
      </div>
    </div>
  );
}
