import type { ClipRequest, JobView } from "$shared/types";
import { formatTime } from "$shared/youtube";
import { api } from "./api";

/**
 * "My clips": jobs this browser started. Persisted in localStorage so a refresh or
 * reopen picks them back up; live status via SSE (/api/job/events).
 */
export interface ClipEntry extends JobView {
  label: string;
  filename: string;
  createdAt: number;
  /** Kept with new jobs so a failed clip can be submitted again after a reload. */
  request?: ClipRequest;
  /** Server will send a Web Push for this job, so skip the local notification. */
  pushed: boolean;
}

const KEY = "clipper.clips";
const TTL_MS = 60 * 60 * 1000; // matches server clip TTL

export const clips: ClipEntry[] = $state(load());

// Jobs started in this page session: these auto-download when done.
const startedHere = new Set<string>();
const streams = new Map<string, EventSource>();

function load(): ClipEntry[] {
  try {
    const saved: ClipEntry[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return saved.filter((c) => Date.now() - c.createdAt < TTL_MS);
  } catch {
    return [];
  }
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(clips));
  } catch {
    // storage blocked (private mode): list just won't survive reload
  }
}

const isFinal = (c: JobView) => c.status === "done" || c.status === "error";

export async function startClip(req: ClipRequest): Promise<ClipEntry> {
  // Ask while still inside the click handler — browsers require a user gesture.
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }

  const push = await pushSubscription();
  const { jobId } = await api.createClip({ ...req, push: push ?? undefined });

  const entry: ClipEntry = {
    id: jobId,
    status: "queued",
    progress: "Queued for processing",
    label: `${formatTime(req.startTime)} – ${formatTime(req.endTime)}${req.format === "shorts" ? " · Shorts" : ""}${
      req.subtitleLang !== "none" ? " · Subs" : ""
    }`,
    filename: `clip_${req.videoId}_${Math.floor(req.startTime)}-${Math.floor(req.endTime)}${
      req.format === "shorts" ? "_shorts" : ""
    }.mp4`,
    createdAt: Date.now(),
    request: req,
    pushed: push !== null,
  };
  clips.unshift(entry);
  startedHere.add(jobId);
  persist();
  track(jobId);
  return entry;
}

export function removeClip(id: string) {
  streams.get(id)?.close();
  streams.delete(id);
  const i = clips.findIndex((c) => c.id === id);
  if (i !== -1) clips.splice(i, 1);
  persist();
}

export type ShareResult = "shared" | "copied";

/** Absolute URL of a finished clip. Dies with the file when the server TTL expires. */
export const clipUrl = (entry: ClipEntry) => new URL(`/clips/${entry.outputPath}`, location.origin).toString();

/**
 * Hands the finished file to the system share sheet — that is how a clip reaches
 * WhatsApp, Instagram or TikTok. This app never posts to an account itself.
 * Desktop browsers usually refuse file shares, so fall back to sharing the URL and
 * then to the clipboard. Throws AbortError when the user dismisses the sheet.
 */
export async function shareClip(entry: ClipEntry): Promise<ShareResult> {
  const url = clipUrl(entry);
  const file = await clipFile(entry).catch(() => null);

  if (file && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: entry.label });
    return "shared";
  }
  if (navigator.share) {
    await navigator.share({ title: entry.label, url });
    return "shared";
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}

async function clipFile(entry: ClipEntry): Promise<File> {
  const res = await fetch(`/clips/${entry.outputPath}`);
  if (!res.ok) throw new Error(`Clip is no longer on the server (${res.status})`);
  const blob = await res.blob();
  return new File([blob], entry.filename, { type: blob.type || "video/mp4" });
}

function track(id: string) {
  if (streams.has(id)) return;
  const es = new EventSource(`/api/job/events?id=${encodeURIComponent(id)}`);
  streams.set(id, es);

  es.onmessage = (e) => {
    const entry = clips.find((c) => c.id === id);
    if (!entry) return es.close();
    const job: JobView = JSON.parse(e.data);
    Object.assign(entry, { status: job.status, progress: job.progress, error: job.error, outputPath: job.outputPath });
    persist();
    if (isFinal(job)) {
      es.close();
      streams.delete(id);
      finished(entry);
    }
  };

  // EventSource retries transient drops itself; CLOSED means the server refused (404 = expired).
  es.onerror = () => {
    if (es.readyState !== EventSource.CLOSED) return;
    streams.delete(id);
    const entry = clips.find((c) => c.id === id);
    if (entry && !isFinal(entry)) {
      entry.status = "error";
      entry.error = "Job no longer exists on the server";
      persist();
    }
  };
}

function finished(entry: ClipEntry) {
  if (entry.status === "done" && entry.outputPath && startedHere.has(entry.id) && !document.hidden) {
    const a = document.createElement("a");
    a.href = `/clips/${entry.outputPath}`;
    a.download = entry.filename;
    a.click();
  }
  if (!entry.pushed && document.hidden) {
    notify(entry.status === "done" ? "Clip ready" : "Clip failed", entry.error ?? entry.label);
  }
}

async function notify(title: string, body: string) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = { body, icon: "/icon-192.png", tag: "clipper" };
  // Android Chrome only allows notifications through the service worker.
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) return reg.showNotification(title, options);
  try {
    new Notification(title, options);
  } catch {
    // unsupported in this context
  }
}

let publicKey: Promise<string | null> | undefined;

/** Web Push subscription when the server has VAPID keys and the user allowed notifications. */
async function pushSubscription(): Promise<PushSubscriptionJSON | null> {
  try {
    if (!("PushManager" in window) || Notification.permission !== "granted") return null;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return null; // SW only registers in production builds
    publicKey ??= fetch("/api/push/key").then((r) => (r.ok ? r.json().then((b) => b.publicKey) : null));
    const key = await publicKey;
    if (!key) return null;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    return sub.toJSON();
  } catch {
    return null;
  }
}

// Resume tracking unfinished jobs from a previous page load.
for (const c of clips) if (!isFinal(c)) track(c.id);
persist();
