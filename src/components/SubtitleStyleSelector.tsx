"use client";

import {
  SUBTITLE_STYLES,
  type SubtitleStyle,
} from "@/lib/subtitle-styles";

interface SubtitleStyleSelectorProps {
  selectedStyle: SubtitleStyle;
  onStyleChange: (style: SubtitleStyle) => void;
  disabled: boolean;
}

const SAMPLE_TEXT = "This is how your subtitle looks";

export default function SubtitleStyleSelector({
  selectedStyle,
  onStyleChange,
  disabled,
}: SubtitleStyleSelectorProps) {
  if (disabled) return null;

  return (
    <div className="space-y-3">
      <label className="block text-sm text-gray-400">Subtitle Style</label>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {(Object.keys(SUBTITLE_STYLES) as SubtitleStyle[]).map((key) => {
          const style = SUBTITLE_STYLES[key];
          const isSelected = selectedStyle === key;

          return (
            <button
              key={key}
              onClick={() => onStyleChange(key)}
              className={`relative rounded-xl border-2 transition-all overflow-hidden ${
                isSelected
                  ? "border-blue-500 bg-blue-500/10"
                  : "border-gray-700 bg-gray-800 hover:border-gray-600"
              }`}
            >
              {/* Preview area - simulated video frame */}
              <div className="relative bg-gradient-to-br from-gray-700 to-gray-900 h-24 flex items-end justify-center pb-3">
                {/* Simulated video content */}
                <div className="absolute inset-0 opacity-20">
                  <div className="absolute top-4 left-4 w-8 h-8 rounded-full bg-gray-400" />
                  <div className="absolute top-6 right-6 w-12 h-3 rounded bg-gray-400" />
                  <div className="absolute bottom-10 left-1/2 -translate-x-1/2 w-20 h-14 rounded bg-gray-500" />
                </div>

                {/* Subtitle preview */}
                <span
                  className="relative z-10 inline-block max-w-[90%] text-center leading-tight"
                  style={{
                    fontSize: style.preview.fontSize,
                    fontWeight: style.preview.fontWeight as React.CSSProperties["fontWeight"],
                    color: style.preview.color,
                    background: style.preview.background,
                    textShadow: style.preview.textShadow,
                    padding: style.preview.padding,
                    borderRadius: style.preview.borderRadius,
                    textTransform: style.preview.textTransform as React.CSSProperties["textTransform"],
                    letterSpacing: style.preview.letterSpacing,
                  }}
                >
                  {SAMPLE_TEXT}
                </span>
              </div>

              {/* Label */}
              <div className="px-3 py-2">
                <p className="text-sm font-semibold text-left">{style.name}</p>
                <p className="text-xs text-gray-400 text-left">
                  {style.description}
                </p>
              </div>

              {/* Selected indicator */}
              {isSelected && (
                <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center">
                  <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
