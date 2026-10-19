import { chmod, rename, rm, stat } from "node:fs/promises";
import { config } from "./config";

// yt-dlp cookies (Settings page). Server-wide: one file for every yt-dlp call, whoever saved it.
// The content is a Google session, so it is never sent back to the browser; status only.

export interface CookieStatus {
  saved: boolean;
  count?: number;
  updatedAt?: number;
  /** Earliest expiry of the YouTube sign-in cookies (ms), when they have one. */
  expiresAt?: number;
}

// Only what yt-dlp needs for YouTube; anything else in a whole-browser export is dropped.
const KEEP_DOMAIN = /(^|\.)(youtube\.com|google\.com)$/i;
// Sign-in cookies: without them the file is anonymous and won't pass the bot check.
const SIGN_IN = new Set(["LOGIN_INFO", "SID", "__Secure-1PSID", "__Secure-3PSID", "SAPISID"]);

/** Keeps the YouTube/Google cookie lines of a Netscape cookies.txt. Throws with a user-facing reason. */
export function parseCookies(text: string): { file: string; count: number } {
  const lines = text.replace(/\r/g, "").split("\n").flatMap((line) => {
    // "#HttpOnly_" marks an HttpOnly cookie, not a comment.
    const raw = line.startsWith("#HttpOnly_") ? line.slice("#HttpOnly_".length) : line;
    if (!raw.trim() || raw.startsWith("#")) return [];
    const fields = raw.split("\t");
    if (fields.length !== 7) return [];
    return KEEP_DOMAIN.test(fields[0].replace(/^\./, "")) ? [line] : [];
  });
  if (!lines.length)
    throw new Error("No YouTube cookies found. Export cookies.txt (Netscape format) while on youtube.com.");
  if (!lines.some((line) => SIGN_IN.has(line.split("\t")[5])))
    throw new Error("These cookies are not signed in. Sign in to YouTube first, then export again.");
  return { file: `# Netscape HTTP Cookie File\n${lines.join("\n")}\n`, count: lines.length };
}

export async function cookieStatus(): Promise<CookieStatus> {
  const file = Bun.file(config.ytdlpCookies);
  if (!(await file.exists())) return { saved: false };
  const lines = (await file.text()).split("\n").filter((l) => l.includes("\t"));
  const expiries = lines
    .map((l) => l.split("\t"))
    .filter((f) => SIGN_IN.has(f[5]) && Number(f[4]) > 0)
    .map((f) => Number(f[4]) * 1000);
  return {
    saved: true,
    count: lines.length,
    updatedAt: (await stat(config.ytdlpCookies)).mtimeMs,
    expiresAt: expiries.length ? Math.min(...expiries) : undefined,
  };
}

export async function saveCookies(text: string): Promise<CookieStatus> {
  const { file } = parseCookies(text);
  // Write then rename, so a running yt-dlp never reads half a file.
  const tmp = `${config.ytdlpCookies}.tmp`;
  await Bun.write(tmp, file);
  await chmod(tmp, 0o600);
  await rename(tmp, config.ytdlpCookies);
  return cookieStatus();
}

export async function deleteCookies(): Promise<CookieStatus> {
  await rm(config.ytdlpCookies, { force: true });
  return { saved: false };
}
