/**
 * Transcript Analyzer - identifies viral-worthy moments from video subtitles.
 *
 * Scoring heuristics:
 *  1. Hook phrases     – "here's the thing", "listen", "this is why" etc.
 *  2. Emotion/energy   – exclamations, caps, intensifiers
 *  3. Questions        – engagement drivers
 *  4. Topic statements – "the point is", "most importantly", "the secret"
 *  5. Punchiness       – shorter, denser segments score higher for Shorts
 *  6. Contrast/story   – "but", "however", "plot twist", "the problem is"
 */

// ── Types ────────────────────────────────────────────────────────────────────

export interface TranscriptLine {
  index: number;
  startTime: number;
  endTime: number;
  text: string;
}

export interface ViralMoment {
  startTime: number;
  endTime: number;
  score: number;          // 0-100
  title: string;          // auto-generated summary
  tags: ViralTag[];
  preview: string;        // first ~80 chars of transcript
}

export type ViralTag =
  | "hook"
  | "emotional"
  | "question"
  | "key-point"
  | "story"
  | "punchy"
  | "controversial"
  | "funny"
  | "replayed"
  | "ai";

// ── Pattern dictionaries ─────────────────────────────────────────��───────────

const HOOK_PHRASES = [
  "here's the thing",
  "here is the thing",
  "listen",
  "let me tell you",
  "i'm going to show you",
  "watch this",
  "check this out",
  "you won't believe",
  "the truth is",
  "nobody talks about",
  "stop doing",
  "this changed everything",
  "i was wrong",
  "unpopular opinion",
  "hot take",
  "real talk",
  "dengarkan",
  "yang penting",
  "ini dia",
  "rahasia",
  "tau gak",
  "jadi gini",
  "tahu gak",
  "tahu enggak",
  "tahu nggak",
  "tau enggak",
  "gua kasih tahu",
  "gue kasih tau",
  "saya kasih tahu",
  "aku kasih tahu",
  "coba bayangin",
  "bayangkan",
  "dengerin",
  "faktanya",
  "nah ini",
  "ini penting",
];

const KEY_POINT_PHRASES = [
  "the point is",
  "most importantly",
  "the secret is",
  "the key is",
  "here's why",
  "this is why",
  "the reason is",
  "in other words",
  "bottom line",
  "the takeaway",
  "the lesson",
  "what this means",
  "so basically",
  "the main thing",
  "intinya",
  "kesimpulannya",
  "yang paling penting",
  "jadi intinya",
  "poinnya adalah",
  "kuncinya",
  "pelajarannya",
  "yang gua pelajari",
  "yang gue pelajari",
  "yang saya pelajari",
  "yang aku pelajari",
  "dengan kata lain",
  "pada akhirnya",
  "ujung-ujungnya",
  "makanya",
];

const STORY_PHRASES = [
  "but then",
  "but here's",
  "however",
  "plot twist",
  "the problem is",
  "what happened next",
  "suddenly",
  "out of nowhere",
  "turns out",
  "little did",
  "everything changed",
  "the moment",
  "i realized",
  "that's when",
  "tapi ternyata",
  "tiba-tiba",
  "masalahnya",
  "ternyata",
  "padahal",
  "justru",
  "gara-gara",
  "waktu itu",
  "pertama kali",
  "ceritanya",
];

const EMOTION_WORDS = [
  "amazing", "incredible", "insane", "crazy", "unbelievable",
  "shocking", "mind-blowing", "ridiculous", "absolutely",
  "literally", "seriously", "honestly", "exactly",
  "love", "hate", "obsessed", "terrified", "furious",
  "gila", "luar biasa", "gak percaya", "serius", "banget",
  "parah", "keren", "mantap",
  "gokil", "anjir", "sumpah", "astaga", "wow", "kaget", "nangis", "bangga", "hancur",
];

const CONTROVERSIAL_PHRASES = [
  "people don't realize",
  "nobody wants to hear",
  "controversial",
  "i don't care what",
  "unpopular opinion",
  "fight me",
  "am i the only",
  "overrated",
  "underrated",
  "hot take",
  "orang gak sadar",
  "kebanyakan orang",
  "menurut gua",
  "menurut gue",
  "menurut saya",
  "menurut aku",
  "gak setuju",
  "enggak setuju",
  "salah besar",
  "jangan pernah",
];

// Audience/speaker reaction markers that auto-captions insert, e.g. "[tertawa]".
const LAUGH_MARKER = /\[(tertawa|laughter|laughs|laughing|tepuk tangan|applause)\]/gi;

// ── SRT Parser ───────────────────────────────────────────────────────────────

export function parseSrt(srt: string): TranscriptLine[] {
  const blocks = srt.trim().split(/\n\n+/);
  const lines: TranscriptLine[] = [];

  for (const block of blocks) {
    const parts = block.split("\n");
    const timeLine = parts.find((l) => l.includes("-->"));
    if (!timeLine) continue;

    const [startStr, endStr] = timeLine.split("-->");
    const startTime = parseSrtTime(startStr.trim());
    const endTime = parseSrtTime(endStr.trim());

    const textParts = parts.slice(parts.indexOf(timeLine) + 1);
    const text = textParts
      .join(" ")
      .replace(/<[^>]*>/g, "")  // strip HTML tags
      .replace(/\{[^}]*\}/g, "") // strip SSA tags
      .trim();

    if (text) {
      lines.push({ index: lines.length, startTime, endTime, text });
    }
  }

  return lines;
}

function parseSrtTime(timeStr: string): number {
  const match = timeStr.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return (
    parseInt(match[1]) * 3600 +
    parseInt(match[2]) * 60 +
    parseInt(match[3]) +
    parseInt(match[4]) / 1000
  );
}

// ── Segment builder ──────────────────────────────────────────────────────────

interface Segment {
  lines: TranscriptLine[];
  startTime: number;
  endTime: number;
  text: string;
}

/**
 * Group transcript lines into overlapping segments of ~15-60 seconds.
 * Uses a sliding window approach.
 */
function buildSegments(
  lines: TranscriptLine[],
  minDuration: number = 15,
  maxDuration: number = 60,
  stepLines: number = 3
): Segment[] {
  const segments: Segment[] = [];
  if (lines.length === 0) return segments;

  for (let i = 0; i < lines.length; i += stepLines) {
    const segLines: TranscriptLine[] = [lines[i]];
    let j = i + 1;

    while (j < lines.length) {
      const dur = lines[j].endTime - lines[i].startTime;
      if (dur > maxDuration) break;
      segLines.push(lines[j]);
      j++;
    }

    const duration = segLines[segLines.length - 1].endTime - segLines[0].startTime;
    if (duration < minDuration && j < lines.length) continue;

    segments.push({
      lines: segLines,
      startTime: segLines[0].startTime,
      endTime: segLines[segLines.length - 1].endTime,
      text: segLines.map((l) => l.text).join(" "),
    });
  }

  return segments;
}

// ── Scoring engine ───────────────────────────────────────────────────────────

interface ScoreResult {
  score: number;
  tags: ViralTag[];
  hookCount: number;
  keyPointCount: number;
  storyCount: number;
  emotionCount: number;
  questionCount: number;
  controversialCount: number;
}

function scoreSegment(segment: Segment): ScoreResult {
  const lower = segment.text.toLowerCase();
  const tags: ViralTag[] = [];
  let score = 0;

  // 1. Hook phrases (high value - these open viral clips)
  const hookCount = countPhrases(lower, HOOK_PHRASES);
  if (hookCount > 0) {
    score += Math.min(hookCount * 15, 30);
    tags.push("hook");
  }

  // 2. Key point phrases
  const keyPointCount = countPhrases(lower, KEY_POINT_PHRASES);
  if (keyPointCount > 0) {
    score += Math.min(keyPointCount * 12, 25);
    tags.push("key-point");
  }

  // 3. Story / contrast
  const storyCount = countPhrases(lower, STORY_PHRASES);
  if (storyCount > 0) {
    score += Math.min(storyCount * 10, 20);
    tags.push("story");
  }

  // 4. Emotion / energy
  const emotionCount = countWords(lower, EMOTION_WORDS);
  const exclamationCount = (segment.text.match(/!/g) || []).length;
  const capsWords = (segment.text.match(/\b[A-Z]{2,}\b/g) || []).length;
  const emotionTotal = emotionCount + exclamationCount + capsWords;
  if (emotionTotal > 0) {
    score += Math.min(emotionTotal * 5, 20);
    tags.push("emotional");
  }

  // 5. Questions (engagement)
  const questionCount = (segment.text.match(/\?/g) || []).length;
  if (questionCount > 0) {
    score += Math.min(questionCount * 8, 15);
    tags.push("question");
  }

  // 6. Controversial
  const controversialCount = countPhrases(lower, CONTROVERSIAL_PHRASES);
  if (controversialCount > 0) {
    score += Math.min(controversialCount * 12, 20);
    tags.push("controversial");
  }

  // 7. Laughter / applause — strong signal that a moment landed
  const laughCount = (segment.text.match(LAUGH_MARKER) || []).length;
  if (laughCount > 0) {
    score += Math.min(laughCount * 12, 25);
    tags.push("funny");
  }

  // 8. Punchiness bonus - shorter segments with high density score better
  const duration = segment.endTime - segment.startTime;
  const wordCount = segment.text.split(/\s+/).length;
  if (duration <= 30 && wordCount > 10 && score > 15) {
    score += 10;
    tags.push("punchy");
  }

  // 9. Density normalization - reward concentrated signals
  const signalCount =
    hookCount + keyPointCount + storyCount + emotionTotal + questionCount + controversialCount + laughCount;
  const density = signalCount / Math.max(wordCount, 1);
  score += Math.round(density * 50);

  return {
    score: Math.min(score, 100),
    tags,
    hookCount,
    keyPointCount,
    storyCount,
    emotionCount: emotionTotal,
    questionCount,
    controversialCount,
  };
}

function countPhrases(text: string, phrases: string[]): number {
  return phrases.reduce((count, phrase) => {
    let idx = 0;
    let c = 0;
    while ((idx = text.indexOf(phrase, idx)) !== -1) {
      c++;
      idx += phrase.length;
    }
    return count + c;
  }, 0);
}

function countWords(text: string, words: string[]): number {
  const textWords = new Set(text.split(/\s+/));
  return words.filter((w) => textWords.has(w)).length;
}

// ── Title generator ──────────────────────────────────────────────────────────

function generateTitle(segment: Segment, tags: ViralTag[]): string {
  const sentences = segment.text
    .replace(LAUGH_MARKER, "")
    .replace(/\[[^\]]*\]/g, "") // other caption markers: [mendengus], [Music]...
    .split(/(?<=[.!?])\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 12);

  const firstWith = (phrases: string[]) => sentences.find((t) => phrases.some((p) => t.toLowerCase().includes(p)));

  const candidate =
    (tags.includes("hook") && firstWith(HOOK_PHRASES)) ||
    (tags.includes("key-point") && firstWith(KEY_POINT_PHRASES)) ||
    (tags.includes("controversial") && firstWith(CONTROVERSIAL_PHRASES)) ||
    (tags.includes("question") && sentences.find((t) => t.endsWith("?"))) ||
    (tags.includes("story") && firstWith(STORY_PHRASES)) ||
    sentences[0] ||
    segment.lines[0].text;

  return truncateWords(candidate, 70);
}

function truncateWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ")).trim()}...`;
}

// ── Main API ─────────────────────────────────────────────────────────────────

export interface AnalyzeOptions {
  maxResults?: number;
  minScore?: number;
  preferShort?: boolean;  // prefer shorter clips (for Shorts)
}

export function analyzeTranscript(
  srtContent: string,
  options: AnalyzeOptions = {}
): ViralMoment[] {
  const {
    maxResults = 10,
    minScore = 20,
    preferShort = false,
  } = options;

  const lines = parseSrt(srtContent);
  if (lines.length === 0) return [];

  const minDur = preferShort ? 10 : 15;
  const maxDur = preferShort ? 45 : 60;
  const segments = buildSegments(lines, minDur, maxDur);

  const scored = segments.map((seg) => {
    const result = scoreSegment(seg);
    return { segment: seg, ...result };
  });

  // Filter by minimum score
  const filtered = scored.filter((s) => s.score >= minScore);

  // Sort by score descending
  filtered.sort((a, b) => b.score - a.score);

  // Deduplicate overlapping moments (keep higher-scored one)
  const moments: ViralMoment[] = [];
  for (const item of filtered) {
    if (moments.length >= maxResults) break;

    const overlaps = moments.some((m) => {
      const overlapStart = Math.max(m.startTime, item.segment.startTime);
      const overlapEnd = Math.min(m.endTime, item.segment.endTime);
      const overlap = overlapEnd - overlapStart;
      const shorter = Math.min(
        m.endTime - m.startTime,
        item.segment.endTime - item.segment.startTime
      );
      return overlap > shorter * 0.5; // >50% overlap
    });

    if (overlaps) continue;

    const preview = item.segment.text.slice(0, 80).trim();

    moments.push({
      startTime: Math.floor(item.segment.startTime),
      endTime: Math.ceil(item.segment.endTime),
      score: item.score,
      title: generateTitle(item.segment, item.tags),
      tags: item.tags,
      preview: preview.length < item.segment.text.length ? `${preview}...` : preview,
    });
  }

  // Sort final output by time
  moments.sort((a, b) => a.startTime - b.startTime);

  return moments;
}
