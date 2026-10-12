/**
 * Append fresh VAPID keys to .env (creating it from .env.example if missing).
 * The private key goes straight into the gitignored .env and is never printed.
 */
import { appendFileSync, chmodSync, copyFileSync, existsSync, readFileSync } from "node:fs";
import webpush from "web-push";

if (!existsSync(".env")) copyFileSync(".env.example", ".env");
if (/^VAPID_PRIVATE_KEY=.+/m.test(readFileSync(".env", "utf8"))) {
  console.error("VAPID_PRIVATE_KEY already set in .env — remove it first to rotate (existing push subscriptions will stop working).");
  process.exit(1);
}

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
appendFileSync(".env", `\nVAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
chmodSync(".env", 0o600);
console.log("VAPID keys written to .env. Also set VAPID_SUBJECT (mailto: or https: URL). Restart the server.");
