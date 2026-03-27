"use client";

import type { SubtitleStyle } from "@/lib/subtitle-styles";
import SubtitleStyleSelector from "./SubtitleStyleSelector";

export type VideoFormat = "landscape" | "shorts";
export type SubtitleOption = "none" | string;

interface FormatSelectorProps {
  format: VideoFormat;
  onFormatChange: (format: VideoFormat) => void;
  subtitleOption: SubtitleOption;
  onSubtitleChange: (option: SubtitleOption) => void;
  subtitleStyle: SubtitleStyle;
  onSubtitleStyleChange: (style: SubtitleStyle) => void;
  availableLanguages: string[];
}

const LANG_LABELS: Record<string, string> = {
  en: "English",
  id: "Indonesia",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  ru: "Russian",
  ar: "Arabic",
  hi: "Hindi",
  th: "Thai",
  vi: "Vietnamese",
  ms: "Malay",
};

function getLangLabel(code: string): string {
  const base = code.split("-")[0];
  return LANG_LABELS[base] || code;
}

export default function FormatSelector({
  format,
  onFormatChange,
  subtitleOption,
  onSubtitleChange,
  subtitleStyle,
  onSubtitleStyleChange,
  availableLanguages,
}: FormatSelectorProps) {
  return (
    <div className="space-y-5">
      {/* Format Selection */}
      <div>
        <label className="block text-sm text-gray-400 mb-2">Output Format</label>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => onFormatChange("landscape")}
            className={`p-4 rounded-xl border-2 transition-all ${
              format === "landscape"
                ? "border-blue-500 bg-blue-500/10"
                : "border-gray-700 bg-gray-800 hover:border-gray-600"
            }`}
          >
            <div className="flex flex-col items-center gap-2">
              <div className="w-16 h-9 rounded border-2 border-current" />
              <span className="text-sm font-medium">Landscape</span>
              <span className="text-xs text-gray-400">16:9 · 1920x1080</span>
            </div>
          </button>
          <button
            onClick={() => onFormatChange("shorts")}
            className={`p-4 rounded-xl border-2 transition-all ${
              format === "shorts"
                ? "border-blue-500 bg-blue-500/10"
                : "border-gray-700 bg-gray-800 hover:border-gray-600"
            }`}
          >
            <div className="flex flex-col items-center gap-2">
              <div className="w-9 h-16 rounded border-2 border-current" />
              <span className="text-sm font-medium">YouTube Shorts</span>
              <span className="text-xs text-gray-400">9:16 · 1080x1920</span>
            </div>
          </button>
        </div>
      </div>

      {/* Subtitle Language */}
      <div>
        <label className="block text-sm text-gray-400 mb-2">Subtitles</label>
        <select
          value={subtitleOption}
          onChange={(e) => onSubtitleChange(e.target.value)}
          className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white focus:border-blue-500 focus:outline-none transition-colors"
        >
          <option value="none">No Subtitles</option>
          {availableLanguages.map((lang) => (
            <option key={lang} value={lang}>
              {getLangLabel(lang)}
            </option>
          ))}
        </select>
      </div>

      {/* Subtitle Style - only shown when subtitle is selected */}
      <SubtitleStyleSelector
        selectedStyle={subtitleStyle}
        onStyleChange={onSubtitleStyleChange}
        disabled={subtitleOption === "none"}
      />
    </div>
  );
}
