import { z } from "zod";
import { WORD_ANIMATIONS, WORD_POSITIONS, type WordAnimation, type WordPosition } from "$shared/subtitle-styles";
import { BANNER_RATIOS, type BannerRatio } from "$shared/banner";
import { TEXT_FONTS, TEXT_LIMITS, TEXT_SLOTS, type TextSlot } from "$shared/overlay";
import { CLIP_SPEEDS, MAX_PRESETS, TRENDING_CATEGORIES, type TrendingCategory } from "$shared/types";

// These values end up as yt-dlp/ffmpeg arguments and inside ASS files — keep them strict.
export const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Invalid videoId");
// yt-dlp treats "all" as every language: hundreds of machine translations -> YouTube 429 -> IP ban.
const lang = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,20}$/, "Invalid language")
  .refine((l) => l.toLowerCase() !== "all", "Pick one subtitle language");
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const customSubtitleConfig = z.object({
  fontFamily: z.string().regex(/^[A-Za-z0-9 ]{1,40}$/),
  fontSize: z.union([z.enum(["small", "medium", "large"]), z.number().int().min(12).max(80)]),
  fontColor: hex,
  bold: z.boolean(),
  outlineColor: hex,
  outlineSize: z.number().int().min(0).max(10),
  backgroundColor: z.union([hex, z.literal("none")]),
  position: z.enum(["bottom", "center"]),
  textTransform: z.enum(["none", "uppercase"]),
});

// Ends up in ffmpeg filter strings: only the fixed steps.
const speed = z.number().refine((v) => (CLIP_SPEEDS as readonly number[]).includes(v), "Unsupported speed");
const subtitleStyle = z.enum(["classic", "boxed", "karaoke", "popup", "outline", "custom"]);
const wordAnimation = z.enum(Object.keys(WORD_ANIMATIONS) as [WordAnimation, ...WordAnimation[]]);
const wordPosition = z.enum(Object.keys(WORD_POSITIONS) as [WordPosition, ...WordPosition[]]);

// Text layers end up in an ASS file: overlayAss() strips markup, every number is bounded here.
const textLayer = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
  role: z.enum(["source", "headline", "text"]),
  text: z.string().max(TEXT_LIMITS.chars).regex(/^(?:[^\p{Cc}]|\n)*$/u, "Text can't contain control characters"),
  slot: z.enum(["custom", ...Object.keys(TEXT_SLOTS)] as ["custom", ...TextSlot[]]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  align: z.number().int().min(1).max(9),
  style: z.object({
    font: z.enum(TEXT_FONTS),
    size: z.number().int().min(16).max(160),
    color: hex,
    highlight: hex,
    outline: z.number().int().min(0).max(10),
    outlineColor: hex,
    box: z.union([hex, z.literal("none")]),
    bold: z.boolean(),
    uppercase: z.boolean(),
  }),
});
const texts = z.array(textLayer).max(TEXT_LIMITS.layers, `Up to ${TEXT_LIMITS.layers} texts`);

const banner = z.object({
  ratio: z.enum(Object.keys(BANNER_RATIOS) as [BannerRatio, ...BannerRatio[]]),
  top: hex,
  bottom: hex,
});

// The server POSTs to this endpoint, so only real browser push services are allowed
// (otherwise it's an SSRF hole into the LAN).
const PUSH_HOSTS =
  /(^|\.)(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

const pushSubscription = z.object({
  endpoint: z.url({ protocol: /^https$/, hostname: PUSH_HOSTS, error: "Unsupported push service" }).max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export const clipRequest = z
  .object({
    videoId,
    startTime: z.number().min(0),
    endTime: z.number().positive(),
    format: z.enum(["landscape", "shorts"]).default("landscape"),
    cropX: z.number().min(0).max(1).default(0.5), // ends up inside an ffmpeg expression
    autoFrame: z.boolean().default(false),
    subtitleLang: z.union([lang, z.literal("none")]).default("none"),
    subtitleDelay: z.number().min(-10).max(10).default(0),
    speed: speed.default(1),
    subtitleStyle: subtitleStyle.default("karaoke"),
    customSubtitleConfig: customSubtitleConfig.optional(),
    wordAnimation: wordAnimation.default("none"),
    wordPosition: wordPosition.default("center"),
    texts: texts.optional(),
    banner: banner.optional(), // Shorts only; colours end up in the ffmpeg graph
    push: pushSubscription.optional(),
  })
  .refine((r) => r.endTime > r.startTime, "End time must be greater than start time")
  .refine((r) => r.endTime - r.startTime <= 600, "Clip duration cannot exceed 10 minutes");

export const clipPreset = z.object({
  name: z.string().trim().min(1, "Name the preset").max(40).regex(/^[^\p{Cc}]*$/u),
  format: z.enum(["landscape", "shorts"]),
  autoFrame: z.boolean(),
  speed,
  subtitles: z.boolean(),
  subtitleStyle,
  customSubtitleConfig,
  wordAnimation,
  wordPosition,
  banner: banner.nullable(),
  texts: texts.optional(),
  source: z.boolean().optional(),
});
export const presetQuery = z.object({ name: z.string().max(40) });
export { MAX_PRESETS };

export const videoQuery = z.object({ videoId });
// Same range rules as a clip: this downloads and scans the range.
export const framingRequest = z
  .object({ videoId, startTime: z.number().min(0), endTime: z.number().positive() })
  .refine((r) => r.endTime > r.startTime, "End time must be greater than start time")
  .refine((r) => r.endTime - r.startTime <= 600, "Clip duration cannot exceed 10 minutes");
// cookies.txt upload (Settings); whole-browser exports can be large, 2 MB is plenty for YouTube.
export const cookiesBody = z.object({ text: z.string().max(2_000_000, "Cookie file too large") });
export const subtitleStyleBody = z.object({ config: customSubtitleConfig });
export const srtQuery = z.object({ videoId, lang: lang.default("en") });
export const jobQuery = z.object({ id: z.uuid() });
export const aiRequest = z.object({
  videoId,
  lang,
  preferShort: z.boolean().default(false),
  fresh: z.boolean().default(false), // bypass the cache (costs tokens)
});
export const trendingQuery = z.object({
  category: z.enum(Object.keys(TRENDING_CATEGORIES) as [TrendingCategory, ...TrendingCategory[]]).default("podcast"),
});

// YouTube rejects < and > in titles, descriptions and tags.
const ytText = (max: number) =>
  z.string().trim().max(max).refine((s) => !/[<>]/.test(s), "YouTube does not allow < or > in titles, descriptions or tags");

export const clipJobBody = z.object({ jobId: z.uuid(), fresh: z.boolean().default(false) }); // fresh = "Suggest again" (costs tokens)
export const uploadQuery = z.object({ jobId: z.uuid() });
export const youtubeUpload = z.object({
  jobId: z.uuid(),
  title: ytText(100).pipe(z.string().min(1, "Title is required")),
  description: ytText(5000).default(""),
  tags: z
    .array(ytText(100).pipe(z.string().min(1)))
    .max(30)
    .default([])
    .refine((t) => t.join(",").length <= 500, "Tags are too long (500 characters in total)"),
  privacy: z.enum(["private", "unlisted", "public"]).default("private"),
});
