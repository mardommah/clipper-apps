<script lang="ts">
  import { api, type CookieStatus } from "../lib/api";

  let status = $state<CookieStatus | null>(null);
  let text = $state("");
  let busy = $state(false);
  let error = $state("");
  let notice = $state("");

  const date = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  api.cookies().then((s) => (status = s)).catch((err) => (error = err.message));

  async function act(fn: () => Promise<CookieStatus>, done: string) {
    busy = true;
    error = notice = "";
    try {
      status = await fn();
      text = "";
      notice = done;
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function pickFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (file) text = await file.text();
  }
</script>

<div class="mb-6"><h1 class="text-2xl font-semibold">Settings</h1></div>

<section class="card max-w-2xl p-5">
  <h2 class="text-base font-semibold">YouTube cookies</h2>
  <p class="mt-1 text-sm leading-relaxed text-ink-2">
    Needed when loading a video fails with "Sign in to confirm you're not a bot" or HTTP 429: YouTube has flagged the server's IP. The server then downloads as a signed-in account.
  </p>

  <div class="mt-4 rounded-lg bg-surface-2 p-3 text-sm">
    {#if !status}
      <span class="text-ink-3">Checking...</span>
    {:else if status.saved}
      <p><span class="font-semibold">Saved</span> · <span class="font-mono text-xs">{status.count} cookies</span></p>
      <p class="mt-1 text-xs text-ink-3">
        Updated <span class="font-mono">{date(status.updatedAt!)}</span>{#if status.expiresAt} · sign-in expires <span class="font-mono">{date(status.expiresAt)}</span>{/if}
      </p>
    {:else}
      <p class="text-ink-2">No cookies saved. yt-dlp downloads without signing in.</p>
    {/if}
  </div>

  <ol class="mt-4 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-ink-2">
    <li>Use a spare Google account, not your main one: YouTube may block accounts used for downloading.</li>
    <li>Open a private window, sign in on youtube.com.</li>
    <li>Export cookies with a "Get cookies.txt" browser extension (Netscape format).</li>
    <li>Close the private window right away, so the session is not rotated and the cookies stay valid.</li>
    <li>Upload the file or paste its content below.</li>
  </ol>

  <div class="mt-4 space-y-3">
    <label class="block text-xs text-ink-3">
      cookies.txt file
      <input type="file" accept=".txt,text/plain" onchange={pickFile} class="mt-1 block w-full text-sm" />
    </label>
    <label class="block text-xs text-ink-3">
      Or paste
      <textarea bind:value={text} rows="5" spellcheck="false" autocomplete="off" placeholder="# Netscape HTTP Cookie File" class="field mt-1 font-mono text-xs"></textarea>
    </label>
    <p class="text-xs text-ink-3">Only youtube.com and google.com cookies are kept. They are shared by everyone using this server and never shown again.</p>
    <div class="flex flex-wrap gap-2">
      <button disabled={busy || !text.trim()} onclick={() => act(() => api.saveCookies(text), "Cookies saved. Load the video again.")} class="btn btn-primary">Save cookies</button>
      {#if status?.saved}
        <button disabled={busy} onclick={() => act(api.deleteCookies, "Cookies removed.")} class="btn btn-quiet">Remove</button>
      {/if}
    </div>
    {#if error}<p role="alert" class="text-xs text-warn">{error}</p>{/if}
    {#if notice}<p role="status" class="text-xs text-ink-2">{notice}</p>{/if}
  </div>
</section>
