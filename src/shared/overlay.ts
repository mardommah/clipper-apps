import { bannerBox, SHORTS_H, type Banner } from "./banner";
import { ASS_TO_CSS_SIZE } from "./subtitle-styles";

/**
 * Text burned on top of the whole clip (news-clip style): a small source credit in the top-right
 * corner and a headline naming what the clip is about, top centre. Empty string = not shown.
 * `*word*` in the headline is highlighted (yellow), like the highlighted words of a news headline.
 */
export interface ClipOverlay {
  source: string;
  headline: string;
}

export const OVERLAY_LIMITS = { source: 60, headline: 120 } as const;
export const HEADLINE_HIGHLIGHT = "#FFD700";

/** Default credit for a channel handle ("@curhatbang") or name. */
export const sourceCredit = (channel: string) => (channel ? `Source: YT/${channel}` : "");

/**
 * Typed text -> one plain line. Strips what ASS would read as markup: `{...}` override tags and
 * `\` escapes (`\N` = line break, `\h`). Line breaks become spaces; libass wraps by itself.
 */
export const overlayText = (text: string) => text.replace(/\{[^}]*\}/g, "").replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim();

/** Headline split on `*...*` into plain and highlighted runs. An unclosed `*` stays literal. */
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

/**
 * Sizes and margins in ASS PlayRes pixels (1080x1920 Shorts, 1920x1080 landscape). Export AND preview.
 * With a banner the headline sits on the band, its last line `headlineAbove` px above the video box
 * (bottom aligned, so extra lines grow upwards instead of into the video).
 */
function metrics(isShorts: boolean, banner?: Banner | null) {
  if (!isShorts) return { width: 1920, height: 1080, sourceSize: 28, headlineSize: 50, edge: 36, headlineTop: 90, headlineSide: 220, headlineAbove: null };
  const above = banner ? 1920 - bannerBox(banner.ratio).y * (1920 / SHORTS_H) + 36 : null;
  return { width: 1080, height: 1920, sourceSize: 34, headlineSize: 66, edge: 48, headlineTop: 130, headlineSide: 70, headlineAbove: above };
}

/** ASS colour &H00BBGGRR from #RRGGBB. */
const assColour = (hex: string) => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/** Full ASS file for the overlay, burned with a second `ass` filter after the subtitles. */
export function overlayAss(overlay: ClipOverlay, isShorts: boolean, banner?: Banner | null): string {
  const m = metrics(isShorts, banner);
  const source = overlayText(overlay.source);
  // Upper case BEFORE tags are added, like srtToAss: ASS tags are case sensitive.
  const headline = headlineParts(overlayText(overlay.headline).toUpperCase())
    .map((p) => (p.highlight ? `{\\1c${assColour(HEADLINE_HIGHLIGHT)}&}${p.text}{\\1c&H00FFFFFF&}` : p.text))
    .join("");
  // Shown for the whole clip; libass stops at the end of the video anyway.
  const line = (style: string, text: string) => `Dialogue: 0,0:00:00.00,9:59:59.00,${style},,0,0,0,,${text}\n`;

  return `[Script Info]
Title: Clip Overlay
ScriptType: v4.00+
PlayResX: ${m.width}
PlayResY: ${m.height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Source,Arial,${m.sourceSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,1,9,${m.edge},${m.edge},${m.edge},1
Style: Headline,Arial,${m.headlineSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,4,2,${m.headlineAbove === null ? 8 : 2},${m.headlineSide},${m.headlineSide},${m.headlineAbove ?? m.headlineTop},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${source ? line("Source", source) : ""}${headline ? line("Headline", headline) : ""}`;
}

export const hasOverlay = (overlay?: ClipOverlay) => !!overlay && !!(overlayText(overlay.source) || overlayText(overlay.headline));

/** CSS for the editor preview, from the same numbers as overlayAss (container must be `container-type: size`). */
export function overlayPreviewLayout(isShorts: boolean, banner?: Banner | null) {
  const m = metrics(isShorts, banner);
  const cqh = (px: number) => `${(px * ASS_TO_CSS_SIZE / m.height) * 100}cqh`;
  const pct = (px: number, of: number) => `${(px / of) * 100}%`;
  return {
    source: { fontSize: cqh(m.sourceSize), top: pct(m.edge, m.height), right: pct(m.edge, m.width) },
    headline: {
      fontSize: cqh(m.headlineSize),
      top: m.headlineAbove === null ? pct(m.headlineTop, m.height) : undefined,
      bottom: m.headlineAbove === null ? undefined : pct(m.headlineAbove, m.height),
      side: pct(m.headlineSide, m.width),
    },
  };
}
