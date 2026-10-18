export type SubtitleStyle = "classic" | "boxed" | "karaoke" | "popup" | "outline" | "custom";

/**
 * Word-by-word captions (TikTok/CapCut style), any subtitle style: only the word being spoken is on
 * screen, and it pops or fades in. Building the whole line up word by word was tried and dropped:
 * users read it as the sentence, not word by word.
 */
export const WORD_ANIMATIONS = { none: "Off", pop: "Pop", fade: "Fade" } as const;
// "word" = the old name of pop, still in jobs queued before the rename.
export type WordAnimation = keyof typeof WORD_ANIMATIONS | "word";

/** Where word-by-word captions sit. Center by default (CapCut style); bottom keeps the style's margin. */
export const WORD_POSITIONS = { center: "Center", bottom: "Bottom" } as const;
export type WordPosition = keyof typeof WORD_POSITIONS;

/** Fade/pop length per word, ms. Same in the burn-in and the preview CSS. */
export const WORD_ANIMATION_MS = 150;

/**
 * Splits a cue into words with the ms (from cue start) each one appears. SRT has no word timings,
 * so the cue is spread by character count: speech time roughly follows the letters spoken.
 * Whitespace (incl. line breaks) stays attached as separate tokens with `at: -1`.
 */
export function wordTimings(text: string, durationMs: number): { text: string; at: number }[] {
  const tokens = text.split(/(\s+)/).filter(Boolean);
  const total = tokens.reduce((n, t) => (/\S/.test(t) ? n + t.length : n), 0);
  let before = 0;
  return tokens.map((t) => {
    if (!/\S/.test(t)) return { text: t, at: -1 };
    const at = Math.floor((before / total) * durationMs);
    before += t.length;
    return { text: t, at };
  });
}

/** Tags at the start of each one-word Dialogue: pop = scale 60 -> 112 -> 100%, fade = alpha in. */
const ASS_WORD_IN = {
  pop: `{\\fscx60\\fscy60\\t(0,90,\\fscx112\\fscy112)\\t(90,${WORD_ANIMATION_MS},\\fscx100\\fscy100)}`,
  fade: `{\\fad(${WORD_ANIMATION_MS},0)}`,
};

export interface CustomSubtitleConfig {
  fontFamily: string;
  fontSize: "small" | "medium" | "large" | number;
  fontColor: string;
  bold: boolean;
  outlineColor: string;
  outlineSize: number;
  backgroundColor: string;
  position: "bottom" | "center";
  textTransform: "none" | "uppercase";
}

export const DEFAULT_CUSTOM_CONFIG: CustomSubtitleConfig = {
  fontFamily: "Arial",
  fontSize: "medium",
  fontColor: "#ffffff",
  bold: true,
  outlineColor: "#000000",
  outlineSize: 2,
  backgroundColor: "none",
  position: "bottom",
  textTransform: "none",
};

export interface SubtitleStyleConfig {
  name: string;
  description: string;
  preview: {
    fontSize: string;
    fontWeight: string;
    color: string;
    background: string;
    textShadow: string;
    padding: string;
    borderRadius: string;
    textTransform: string;
    letterSpacing: string;
  };
  // ASS style string for ffmpeg
  assStyle: (opts: { isShorts: boolean }) => string;
}

export const SUBTITLE_STYLES: Record<SubtitleStyle, SubtitleStyleConfig> = {
  classic: {
    name: "Classic",
    description: "Standard bottom subtitle",
    preview: {
      fontSize: "1rem",
      fontWeight: "400",
      color: "#ffffff",
      background: "transparent",
      textShadow:
        "1px 1px 2px #000, -1px -1px 2px #000, 1px -1px 2px #000, -1px 1px 2px #000",
      padding: "4px 8px",
      borderRadius: "0",
      textTransform: "none",
      letterSpacing: "normal",
    },
    assStyle: ({ isShorts }) => {
      const fs = isShorts ? 28 : 22;
      const mv = isShorts ? 80 : 40;
      return `FontSize=${fs},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,MarginV=${mv},Alignment=2,FontName=Arial`;
    },
  },

  boxed: {
    name: "Boxed",
    description: "Text with colored background box",
    preview: {
      fontSize: "1rem",
      fontWeight: "700",
      color: "#ffffff",
      background: "rgba(0, 0, 0, 0.5)",
      textShadow: "none",
      padding: "6px 16px",
      borderRadius: "0",
      textTransform: "none",
      letterSpacing: "normal",
    },
    assStyle: ({ isShorts }) => {
      const fs = isShorts ? 30 : 24;
      const mv = isShorts ? 80 : 40;
      return `FontSize=${fs},PrimaryColour=&H00FFFFFF,${assBox("&H80000000", fs)},MarginV=${mv},Alignment=2,FontName=Arial,Bold=1`;
    },
  },

  karaoke: {
    name: "Karaoke",
    description: "Bold yellow captions",
    preview: {
      fontSize: "1.25rem",
      fontWeight: "700",
      color: "#FFD700",
      background: "transparent",
      textShadow:
        "2px 2px 4px rgba(0,0,0,0.8), 0 0 10px rgba(255,215,0,0.3)",
      padding: "4px 8px",
      borderRadius: "0",
      textTransform: "uppercase",
      letterSpacing: "0.05em",
    },
    assStyle: ({ isShorts }) => {
      const fs = isShorts ? 34 : 26;
      const mv = isShorts ? 100 : 50;
      return `FontSize=${fs},PrimaryColour=&H0000D7FF,SecondaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=3,Shadow=2,MarginV=${mv},Alignment=2,FontName=Impact,Bold=1`;
    },
  },

  popup: {
    name: "Pop-up",
    description: "Large centered captions",
    preview: {
      fontSize: "1.75rem",
      fontWeight: "700",
      color: "#ffffff",
      background: "transparent",
      textShadow:
        "3px 3px 0px #000, -1px -1px 0px #000, 1px -1px 0px #000, -1px 1px 0px #000",
      padding: "4px 8px",
      borderRadius: "0",
      textTransform: "uppercase",
      letterSpacing: "0.1em",
    },
    assStyle: ({ isShorts }) => {
      const fs = isShorts ? 42 : 32;
      // Alignment=5 = center middle
      return `FontSize=${fs},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=3,Shadow=3,MarginV=0,Alignment=5,FontName=Impact,Bold=1`;
    },
  },

  outline: {
    name: "Neon Outline",
    description: "Glowing neon outline effect",
    preview: {
      fontSize: "1.25rem",
      fontWeight: "700",
      color: "#00ff88",
      background: "transparent",
      textShadow:
        "0 0 5px #00ff88, 0 0 10px #00ff88, 0 0 20px #00aa55, 2px 2px 4px rgba(0,0,0,0.8)",
      padding: "4px 8px",
      borderRadius: "0",
      textTransform: "none",
      letterSpacing: "0.02em",
    },
    assStyle: ({ isShorts }) => {
      const fs = isShorts ? 32 : 24;
      const mv = isShorts ? 80 : 40;
      // Green neon: PrimaryColour in &HAABBGGRR format
      return `FontSize=${fs},PrimaryColour=&H0088FF00,OutlineColour=&H0055AA00,Outline=3,Shadow=2,MarginV=${mv},Alignment=2,FontName=Arial,Bold=1`;
    },
  },

  custom: {
    name: "Custom",
    description: "Design your own style",
    preview: {
      fontSize: "1rem",
      fontWeight: "700",
      color: "#ffffff",
      background: "transparent",
      textShadow:
        "1px 1px 2px #000, -1px -1px 2px #000, 1px -1px 2px #000, -1px 1px 2px #000",
      padding: "4px 8px",
      borderRadius: "0",
      textTransform: "none",
      letterSpacing: "normal",
    },
    assStyle: ({ isShorts }) => {
      // Fallback - actual custom style uses customConfigToAssStyle
      const fs = isShorts ? 28 : 22;
      return `FontSize=${fs},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,MarginV=40,Alignment=2,FontName=Arial,Bold=1`;
    },
  },
};

/** Convert hex color (#RRGGBB) to ASS color (&H00BBGGRR) */
function hexToAss(hex: string): string {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `&H00${b.toUpperCase()}${g.toUpperCase()}${r.toUpperCase()}`;
}

/**
 * Background box. libass paints a BorderStyle=3 box in OutlineColour, padded by Outline: with
 * Outline=0 and the colour in BackColour (as this used to be) no box is drawn at all.
 */
function assBox(colour: string, fontSize: number): string {
  return `BorderStyle=3,OutlineColour=${colour},Outline=${Math.max(4, Math.round(fontSize * 0.3))},Shadow=0`;
}

export function customSubtitleFontSize(config: CustomSubtitleConfig, isShorts: boolean): number {
  if (typeof config.fontSize === "number") return config.fontSize;
  const sizes = { small: isShorts ? 22 : 16, medium: isShorts ? 30 : 22, large: isShorts ? 40 : 30 };
  return sizes[config.fontSize];
}

export function customConfigToAssStyle(
  config: CustomSubtitleConfig,
  isShorts: boolean
): string {
  const fs = customSubtitleFontSize(config, isShorts);
  const primary = hexToAss(config.fontColor);
  const outlineCol = hexToAss(config.outlineColor);
  const bold = config.bold ? 1 : 0;
  const alignment = config.position === "center" ? 5 : 2;
  const mv = config.position === "center" ? 0 : isShorts ? 80 : 40;
  // Same 50% alpha as the preview's `${backgroundColor}80`.
  const border = config.backgroundColor !== "none"
    ? assBox(hexToAss(config.backgroundColor).replace("&H00", "&H80"), fs)
    : `BorderStyle=1,OutlineColour=${outlineCol},Outline=${config.outlineSize},Shadow=${Math.min(config.outlineSize, 2)}`;

  return `FontSize=${fs},PrimaryColour=${primary},${border},BackColour=&H80000000,MarginV=${mv},Alignment=${alignment},FontName=${config.fontFamily},Bold=${bold}`;
}

/** Get preview CSS from a CustomSubtitleConfig */
export function customConfigToPreview(config: CustomSubtitleConfig): SubtitleStyleConfig["preview"] {
  const fontSize = customSubtitleFontSize(config, false);
  const hasBg = config.backgroundColor !== "none";

  return {
    fontSize: `${fontSize / 22}rem`,
    fontWeight: config.bold ? "700" : "400",
    color: config.fontColor,
    background: hasBg ? config.backgroundColor + "80" : "transparent",
    textShadow: hasBg
      ? "none"
      : `1px 1px ${config.outlineSize}px ${config.outlineColor}, -1px -1px ${config.outlineSize}px ${config.outlineColor}`,
    padding: hasBg ? "6px 16px" : "4px 8px",
    borderRadius: hasBg ? "8px" : "0",
    textTransform: config.textTransform,
    letterSpacing: "normal",
  };
}

/**
 * Convert SRT content to ASS format with the specified style.
 */
/**
 * YouTube auto captions ("*-orig") roll: each cue stays up until the one after next, so almost
 * every cue overlaps the next one (measured: 1271 of 1282). End each cue where the next begins,
 * so one line shows at a time in sync with speech. Used by the preview and the burned-in ASS.
 */
export function endAtNextStart<T extends { startTime: number; endTime: number }>(cues: T[]): T[] {
  const sorted = [...cues].sort((a, b) => a.startTime - b.startTime);
  return sorted
    .map((cue, i) => {
      const next = sorted[i + 1];
      return next && next.startTime < cue.endTime ? { ...cue, endTime: next.startTime } : cue;
    })
    .filter((cue) => cue.endTime > cue.startTime);
}

export function srtToAss(
  srtContent: string,
  style: SubtitleStyle,
  isShorts: boolean,
  customConfig?: CustomSubtitleConfig,
  animation: WordAnimation = "none",
  wordPosition: WordPosition = "center"
): string {
  const assStyleStr = assStyleFor(style, isShorts, customConfig, animation, wordPosition);

  const resX = isShorts ? 1080 : 1920;
  const resY = isShorts ? 1920 : 1080;

  let ass = `[Script Info]
Title: Clip Subtitles
ScriptType: v4.00+
PlayResX: ${resX}
PlayResY: ${resY}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${parseAssStyle(assStyleStr, isShorts)}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const uppercase = style === "karaoke" || style === "popup" || (style === "custom" && customConfig?.textTransform === "uppercase");
  const cues = [];
  for (const block of srtContent.trim().split(/\n\n+/)) {
    const lines = block.split("\n");
    const timeLine = lines.find((l) => l.includes("-->"));
    if (!timeLine) continue;

    const [startStr, endStr] = timeLine.split("-->");
    const textLines = lines.slice(lines.indexOf(timeLine) + 1);
    // Captions come from the video uploader: drop "{...}" so they can't inject ASS override tags.
    const text = textLines.map((l) => l.replace(/\{[^}]*\}/g, "").replace(/[{}]/g, "")).join("\n");
    cues.push({ startTime: srtSeconds(startStr), endTime: srtSeconds(endStr), text: uppercase ? text.toUpperCase() : text });
  }

  for (const cue of endAtNextStart(cues)) {
    // Case is applied above, before tags are added: upper-cased tags (\FSCX) would break.
    if (animation !== "none") {
      const tags = ASS_WORD_IN[animation === "fade" ? "fade" : "pop"];
      const words = wordTimings(cue.text, (cue.endTime - cue.startTime) * 1000).filter((w) => w.at >= 0);
      words.forEach((w, i) => {
        const start = cue.startTime + w.at / 1000;
        const end = i + 1 < words.length ? cue.startTime + words[i + 1].at / 1000 : cue.endTime;
        if (assTime(end) !== assTime(start))
          ass += `Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${tags}${w.text}\n`;
      });
      continue;
    }
    ass += `Dialogue: 0,${assTime(cue.startTime)},${assTime(cue.endTime)},Default,,0,0,0,,${cue.text.replace(/\n/g, "\\N")}\n`;
  }

  return ass;
}

function parseAssStyle(styleStr: string, isShorts: boolean): string {
  const params = parseAssStyleParams(styleStr);

  const fontName = params["FontName"] || "Arial";
  const fontSize = params["FontSize"] || (isShorts ? "28" : "22");
  const primary = params["PrimaryColour"] || "&H00FFFFFF";
  const secondary = params["SecondaryColour"] || "&H00FFFFFF";
  const outline = params["OutlineColour"] || "&H00000000";
  const back = params["BackColour"] || "&H80000000";
  const bold = params["Bold"] || "0";
  const borderStyle = params["BorderStyle"] || "1";
  const outlineSize = params["Outline"] || "2";
  const shadow = params["Shadow"] || "1";
  const alignment = params["Alignment"] || "2";
  const marginV = params["MarginV"] || "40";

  return `${fontName},${fontSize},${primary},${secondary},${outline},${back},${bold},0,0,0,100,100,0,0,${borderStyle},${outlineSize},${shadow},${alignment},20,20,${marginV},1`;
}

function parseAssStyleParams(styleStr: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const part of styleStr.split(",")) {
    const [key, val] = part.split("=");
    params[key.trim()] = val.trim();
  }
  return params;
}

/**
 * libass (like VSFilter) sizes a font by its cell height (ascent + descent), CSS by its em, so the
 * same number renders smaller in the clip. Measured with Arial (default of every built-in style):
 * cap height 64 px in libass vs 71.6 px in CSS at size 100. Other fonts differ by a few percent.
 */
export const ASS_TO_CSS_SIZE = 64 / 71.6;

/**
 * ASS style settings for export AND preview. Word-by-word captions sit in the middle of the frame
 * (CapCut style) whatever the style says; later keys win in parseAssStyleParams().
 */
function assStyleFor(
  style: SubtitleStyle,
  isShorts: boolean,
  customConfig?: CustomSubtitleConfig,
  animation: WordAnimation = "none",
  wordPosition: WordPosition = "center"
) {
  const base = style === "custom" && customConfig
    ? customConfigToAssStyle(customConfig, isShorts)
    : SUBTITLE_STYLES[style].assStyle({ isShorts });
  if (animation === "none") return base;
  if (wordPosition === "center") return `${base},Alignment=5,MarginV=0`;
  // Bottom: the style's own margin, or the usual bottom margin when the style is centred (Pop-up).
  const params = parseAssStyleParams(base);
  const marginV = params.Alignment === "5" ? (isShorts ? 80 : 40) : (params.MarginV ?? 40);
  return `${base},Alignment=2,MarginV=${marginV}`;
}

/** Layout used by the video preview, read from the same ASS settings as export. */
export function subtitlePreviewLayout(
  style: SubtitleStyle,
  isShorts: boolean,
  customConfig?: CustomSubtitleConfig,
  animation: WordAnimation = "none",
  wordPosition: WordPosition = "center"
) {
  const params = parseAssStyleParams(assStyleFor(style, isShorts, customConfig, animation, wordPosition));
  const outputHeight = isShorts ? 1920 : 1080;
  return {
    fontFamily: params.FontName ?? "Arial",
    fontSize: `clamp(8px, ${Number(params.FontSize ?? 22) * ASS_TO_CSS_SIZE / outputHeight * 100}cqh, 80px)`,
    bottomPercent: Number(params.MarginV ?? 40) / outputHeight * 100,
    position: params.Alignment === "5" ? "center" as const : "bottom" as const,
  };
}

function srtSeconds(srtTime: string): number {
  const match = srtTime.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return +match[1] * 3600 + +match[2] * 60 + +match[3] + +match[4].padEnd(3, "0").slice(0, 3) / 1000;
}

/** Seconds -> ASS "H:MM:SS.cc" (centiseconds, truncated like the SRT it came from). */
function assTime(sec: number): string {
  const cs = Math.floor(sec * 100 + 1e-6);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360_000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}
