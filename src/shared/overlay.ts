import { bannerBox, SHORTS_H, type Banner } from "./banner";
import { ASS_TO_CSS_SIZE } from "./subtitle-styles";

/**
 * Text layers burned over the whole clip (news-clip style): a source credit, a headline naming what
 * the clip is about, and any extra text. Each layer has its own style and sits either on a named
 * slot (resolved at render time, so "Above video" follows the banner box) or at a custom point the
 * user dragged it to. `*word*` is highlighted. Shared by the render (overlayAss) and the editor
 * preview (textLayerCss), so both place text the same way.
 */
export const TEXT_SLOTS = {
  "top-left": "Top left",
  top: "Top",
  "top-right": "Top right",
  "middle-left": "Left",
  middle: "Middle",
  "middle-right": "Right",
  "bottom-left": "Bottom left",
  bottom: "Bottom",
  "bottom-right": "Bottom right",
  "above-video": "Above video",
  "below-video": "Below video",
} as const;
export type TextSlot = keyof typeof TEXT_SLOTS;

export const TEXT_FONTS = ["Arial", "Impact", "Helvetica", "Verdana", "Georgia", "Courier New", "Times New Roman"] as const;

export interface TextStyle {
  font: (typeof TEXT_FONTS)[number];
  /** ASS px at Shorts PlayRes (1080x1920); landscape uses LANDSCAPE_SCALE of it. */
  size: number;
  color: string;
  /** Colour of `*highlighted*` words. */
  highlight: string;
  /** Outline width, ASS px like size; 0 = none. Ignored with a box. */
  outline: number;
  outlineColor: string;
  /** Solid box behind each line, or "none". */
  box: string;
  bold: boolean;
  uppercase: boolean;
}

export interface TextLayer {
  id: string;
  /** source/headline get their text filled per video (channel credit, moment title). */
  role: "source" | "headline" | "text";
  text: string;
  /** Named spot, or "custom" = (x, y) fractions of the frame with `align` (ASS numpad) as the anchor. */
  slot: TextSlot | "custom";
  x: number;
  y: number;
  align: number;
  style: TextStyle;
}

export const TEXT_LIMITS = { layers: 8, chars: 200, lines: 6 } as const;
/** Landscape frames are wider than tall: the same size number would be oversized. */
const LANDSCAPE_SCALE = 0.75;

const BASE_STYLE: TextStyle = {
  font: "Arial", size: 56, color: "#FFFFFF", highlight: "#FFD700", outline: 3, outlineColor: "#000000",
  box: "none", bold: true, uppercase: false,
};

// Only a list key: crypto.randomUUID() is missing on plain-http LAN origins (not a secure context).
const layerId = () => Math.random().toString(36).slice(2, 10);

export const newTextLayer = (role: TextLayer["role"], text = ""): TextLayer => {
  const layer: TextLayer = { id: layerId(), role, text, slot: "middle", x: 0.5, y: 0.5, align: 5, style: { ...BASE_STYLE } };
  if (role === "source") return { ...layer, slot: "top-right", style: { ...BASE_STYLE, size: 34, outline: 2 } };
  if (role === "headline") return { ...layer, slot: "above-video", style: { ...BASE_STYLE, size: 66, outline: 4, uppercase: true } };
  return layer;
};

/** Default credit for a channel handle ("@curhatbang") or name. */
export const sourceCredit = (channel: string) => (channel ? `Source: YT/${channel}` : "");

/**
 * Typed text -> clean lines. Strips what ASS would read as markup: `{...}` override tags and
 * `\` escapes (`\N`, `\h`). Keeps line breaks (max TEXT_LIMITS.lines), collapses other whitespace.
 */
export const overlayText = (text: string) =>
  text
    .replace(/\{[^}]*\}/g, "")
    .replace(/[{}\\]/g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .slice(0, TEXT_LIMITS.lines)
    .join("\n")
    .trim();

/** Text split on `*...*` into plain and highlighted runs. An unclosed `*` stays literal. */
export function headlineParts(text: string): { text: string; highlight: boolean }[] {
  const parts: { text: string; highlight: boolean }[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), highlight: false });
    parts.push({ text: m[1], highlight: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), highlight: false });
  return parts;
}

/** Text as it is drawn: cleaned, upper-cased when the style says so (before any tags are added). */
const shownText = (layer: TextLayer) => {
  const text = overlayText(layer.text);
  return layer.style.uppercase ? text.toUpperCase() : text;
};

/** ASS PlayRes of the output and the margin kept from the frame edges. */
const frame = (isShorts: boolean) =>
  isShorts ? { w: 1080, h: 1920, edge: 48, scale: 1, headlineTop: 130 } : { w: 1920, h: 1080, edge: 36, scale: LANDSCAPE_SCALE, headlineTop: 90 };

/** [row, column] of the 3x3 slots. */
const SLOT_GRID: Record<Exclude<TextSlot, "above-video" | "below-video">, [number, number]> = {
  "top-left": [0, 0], top: [0, 1], "top-right": [0, 2],
  "middle-left": [1, 0], middle: [1, 1], "middle-right": [1, 2],
  "bottom-left": [2, 0], bottom: [2, 1], "bottom-right": [2, 2],
};

/**
 * Anchor point (PlayRes px) and ASS alignment of a layer. Slots: rows top/middle/bottom x columns
 * left/centre/right at the edge margin. Above/below video hug the banner box; without a banner,
 * above = top centre under the credit row, below = bottom centre.
 */
export function anchorOf(layer: TextLayer, isShorts: boolean, banner?: Banner | null): { x: number; y: number; align: number } {
  const f = frame(isShorts);
  if (layer.slot === "custom") return { x: layer.x * f.w, y: layer.y * f.h, align: layer.align };
  const box = isShorts && banner ? bannerBox(banner.ratio) : null;
  const gap = 36;
  if (layer.slot === "above-video")
    return box ? { x: f.w / 2, y: (box.y * f.h) / SHORTS_H - gap, align: 2 } : { x: f.w / 2, y: f.headlineTop, align: 8 };
  if (layer.slot === "below-video")
    return box ? { x: f.w / 2, y: ((box.y + box.h) * f.h) / SHORTS_H + gap, align: 8 } : { x: f.w / 2, y: f.h - f.edge, align: 2 };
  const [row, col] = SLOT_GRID[layer.slot];
  // ASS numpad: 7 8 9 top, 4 5 6 middle, 1 2 3 bottom.
  return { x: [f.edge, f.w / 2, f.w - f.edge][col], y: [f.edge, f.h / 2, f.h - f.edge][row], align: [7, 4, 1][row] + col };
}

/** 0 left, 1 centre, 2 right; 0 top, 1 middle, 2 bottom. */
const alignCol = (align: number) => (align - 1) % 3;
const alignRow = (align: number) => (align >= 7 ? 0 : align >= 4 ? 1 : 2);

/**
 * Line width available at an anchor without leaving the frame. libass wraps at PlayResX minus the
 * margins even with \pos (measured), so text anchored near an edge ran off screen; the Dialogue's
 * margins are set from this instead.
 */
function wrapWidth(x: number, align: number, f: ReturnType<typeof frame>): number {
  const col = alignCol(align);
  const room = col === 0 ? f.w - x - f.edge : col === 2 ? x - f.edge : 2 * Math.min(x, f.w - x) - 2 * f.edge;
  return Math.max(160, Math.min(f.w - 2 * f.edge, room));
}

/** ASS colour &H00BBGGRR from #RRGGBB. */
const assColour = (hex: string) => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/** Sizes of a style in PlayRes px for this format. */
function sized(style: TextStyle, isShorts: boolean) {
  const k = frame(isShorts).scale;
  const size = Math.round(style.size * k);
  const hasBox = style.box !== "none";
  return {
    size,
    // libass paints a BorderStyle=3 box in OutlineColour, padded by Outline (see assBox()).
    outline: hasBox ? Math.max(4, Math.round(size * 0.3)) : Math.round(style.outline * k),
    shadow: hasBox || style.outline === 0 ? 0 : Math.min(2, Math.round(style.outline * k)),
    hasBox,
  };
}

/** Full ASS file, burned with a second `ass` filter after the subtitles. */
export function overlayAss(texts: TextLayer[], isShorts: boolean, banner?: Banner | null): string {
  const f = frame(isShorts);
  const shown = texts.map((layer, i) => ({ layer, i, text: shownText(layer) })).filter((t) => t.text);
  const styles = shown.map(({ layer: { style }, i }) => {
    const s = sized(style, isShorts);
    const border = s.hasBox ? assColour(style.box) : assColour(style.outlineColor);
    return `Style: T${i},${style.font},${s.size},${assColour(style.color)},&H00FFFFFF,${border},&H80000000,${style.bold ? 1 : 0},0,0,0,100,100,0,0,${s.hasBox ? 3 : 1},${s.outline},${s.shadow},5,0,0,0,1`;
  });
  const events = shown.map(({ layer, i, text }) => {
    const a = anchorOf(layer, isShorts, banner);
    const base = `{\\1c${assColour(layer.style.color)}&}`;
    const body = headlineParts(text)
      .map((p) => (p.highlight ? `{\\1c${assColour(layer.style.highlight)}&}${p.text}${base}` : p.text))
      .join("")
      .replace(/\n/g, "\\N");
    // Wrap width = PlayResX - MarginL - MarginR.
    const marginR = Math.round(f.w - wrapWidth(a.x, a.align, f));
    // Shown for the whole clip; libass stops at the end of the video anyway.
    return `Dialogue: 0,0:00:00.00,9:59:59.00,T${i},,0,${marginR},0,,{\\an${a.align}\\pos(${Math.round(a.x)},${Math.round(a.y)})}${body}\n`;
  });

  return `[Script Info]
Title: Clip Text
ScriptType: v4.00+
PlayResX: ${f.w}
PlayResY: ${f.h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join("\n")}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("")}`;
}

export const hasText = (texts?: TextLayer[]) => !!texts?.some((t) => overlayText(t.text));

/**
 * Editor preview of one layer, from the same numbers as overlayAss (container must be
 * `container-type: size`). Positioned at the anchor and shifted by the alignment.
 */
export function textLayerCss(layer: TextLayer, isShorts: boolean, banner?: Banner | null) {
  const f = frame(isShorts);
  const a = anchorOf(layer, isShorts, banner);
  const s = sized(layer.style, isShorts);
  const cqh = (px: number) => `${(px / f.h) * 100}cqh`;
  const col = alignCol(a.align);
  const row = alignRow(a.align);
  return {
    left: `${(a.x / f.w) * 100}%`,
    top: `${(a.y / f.h) * 100}%`,
    transform: `translate(${-50 * col}%, ${-50 * row}%)`,
    maxWidth: `${(wrapWidth(a.x, a.align, f) / f.w) * 100}%`,
    textAlign: (["left", "center", "right"] as const)[col],
    fontFamily: `${layer.style.font}, 'Liberation Sans', sans-serif`,
    fontSize: cqh(s.size * ASS_TO_CSS_SIZE),
    fontWeight: layer.style.bold ? "700" : "400",
    color: layer.style.color,
    // Stroke is centred on the glyph edge and painted under the fill: 2x = the outline libass draws.
    stroke: s.hasBox || s.outline === 0 ? "0" : `${cqh(s.outline * 2)} ${layer.style.outlineColor}`,
    shadow: s.shadow ? `${cqh(s.shadow)} ${cqh(s.shadow)} 0 rgba(0,0,0,0.5)` : "none",
    box: s.hasBox ? layer.style.box : null,
    boxPad: cqh(s.outline),
    parts: headlineParts(shownText(layer)),
  };
}

/** Anchor of a layer as frame fractions, so a drag in the preview starts from where it is drawn. */
export function anchorFraction(layer: TextLayer, isShorts: boolean, banner?: Banner | null) {
  const f = frame(isShorts);
  const a = anchorOf(layer, isShorts, banner);
  return { x: a.x / f.w, y: a.y / f.h, align: a.align };
}

/** ClipRequest.overlay from before text layers existed (jobs queued on the old build). */
export function legacyTexts(overlay: { source?: string; headline?: string }): TextLayer[] {
  return [
    ...(overlay.source ? [newTextLayer("source", overlay.source)] : []),
    ...(overlay.headline ? [newTextLayer("headline", overlay.headline)] : []),
  ];
}

/** Layers of a newly opened video: source credit + an empty headline (filled by a picked moment). */
export const defaultTexts = (channel: string): TextLayer[] => [newTextLayer("source", sourceCredit(channel)), newTextLayer("headline")];

/**
 * Same layout (styles, positions, extra text) on another video or from a preset: the source credit
 * becomes this video's channel, the headline takes `headline` (per video). Fresh ids, the list key.
 */
export const refillTexts = (texts: TextLayer[], channel: string, headline: string): TextLayer[] =>
  texts.map((t) => ({
    ...t,
    id: layerId(),
    style: { ...t.style },
    text: t.role === "source" ? sourceCredit(channel) : t.role === "headline" ? headline : t.text,
  }));
