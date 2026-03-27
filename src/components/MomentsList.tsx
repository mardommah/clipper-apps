"use client";

import { formatTime } from "@/lib/youtube";

interface Chapter {
  title: string;
  startTime: number;
  endTime: number;
}

interface MomentsListProps {
  chapters: Chapter[];
  onSelectMoment: (startTime: number, endTime: number) => void;
}

export default function MomentsList({
  chapters,
  onSelectMoment,
}: MomentsListProps) {
  if (chapters.length === 0) {
    return (
      <div className="text-center text-gray-500 py-4">
        <p className="text-sm">No chapters detected in this video</p>
      </div>
    );
  }

  return (
    <div className="space-y-2 max-h-80 overflow-y-auto pr-2">
      {chapters.map((chapter, index) => {
        const duration = chapter.endTime - chapter.startTime;
        return (
          <button
            key={index}
            onClick={() => onSelectMoment(chapter.startTime, chapter.endTime)}
            className="w-full text-left p-3 rounded-lg bg-gray-800 hover:bg-gray-700 transition-colors group"
          >
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate group-hover:text-blue-400 transition-colors">
                  {chapter.title}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formatTime(chapter.startTime)} - {formatTime(chapter.endTime)}
                  <span className="ml-2 text-gray-500">({formatTime(duration)})</span>
                </p>
              </div>
              <div className="ml-3 opacity-0 group-hover:opacity-100 transition-opacity">
                <svg className="w-5 h-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l-4 4m0-4l4 4m6-4a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
