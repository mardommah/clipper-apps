import webpush, { type PushSubscription } from "web-push";
import { config } from "./config";

const { publicKey, privateKey, subject } = config.vapid;
const enabled = publicKey !== "" && privateKey !== "";
if (enabled) webpush.setVapidDetails(subject, publicKey, privateKey);

/** VAPID public key for the browser, or null when push isn't configured. */
export const pushPublicKey = enabled ? publicKey : null;

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

/** Best effort: a failed push must never fail the job. */
export async function sendPush(subscriptionJson: string, payload: PushPayload) {
  if (!enabled) return;
  try {
    const sub: PushSubscription = JSON.parse(subscriptionJson);
    await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 60 * 60 });
  } catch (err) {
    console.warn(`[push] failed: ${err instanceof Error ? err.message : err}`);
  }
}
