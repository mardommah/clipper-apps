<script lang="ts">
  import { clips, removeClip, shareClip, startClip, type ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";

  let { mode = "library", onopen }: { mode?: "library" | "recent"; onopen?: (clip: ClipEntry) => void } = $props();

  let permission = $state(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  /** Per clip feedback for the share action, since the share sheet gives none on failure. */
  let shareNote = $state<Record<string, string>>({});
  let retrying = $state<string | null>(null);

  async function enableNotifications() {
    permission = await Notification.requestPermission();
  }

  async function share(clip: ClipEntry) {
    shareNote = { ...shareNote, [clip.id]: "" };
    try {
      const result = await shareClip(clip);
      if (result === "copied") shareNote = { ...shareNote, [clip.id]: "Link copied. It stops working in 1 hour." };
    } catch (err) {
      // The user closing the share sheet is not a failure.
      if ((err as Error).name === "AbortError") return;
      shareNote = { ...shareNote, [clip.id]: (err as Error).message };
    }
  }

  async function retry(clip: ClipEntry) {
    if (!clip.request || retrying) return;
    retrying = clip.id;
    shareNote = { ...shareNote, [clip.id]: "" };
    try {
      onopen?.(await startClip(clip.request));
    } catch (err) {
      shareNote = { ...shareNote, [clip.id]: err instanceof Error ? err.message : "Could not retry the clip." };
    } finally {
      retrying = null;
    }
  }
</script>

{#if clips.length > 0 || mode === "library"}
  <section class={mode === "library" ? "mb-5" : "mt-8"}>
    <div class="mb-3 flex items-center justify-between gap-3">
      <h3 class="panel-label">{mode === "recent" ? "Recent" : "Clips"}</h3>
      {#if permission === "default"}
        <button onclick={enableNotifications} class="text-xs text-ink-2 underline underline-offset-2 hover:text-ink">
          Notify me when a clip is done
        </button>
      {:else if permission === "denied"}
        <span class="text-xs text-ink-3">Notifications blocked in browser settings</span>
      {/if}
    </div>

    {#if clips.length === 0}
      <div class="card p-6 text-center">
        <h4 class="font-medium">No clips yet</h4>
        <p class="mt-2 text-sm leading-relaxed text-ink-2">Finished clips stay here for 1 hour, then the server deletes the file. Paste a YouTube link to create one.</p>
      </div>
    {:else}
    <ul class={mode === "library" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3" : "space-y-2"}>
      {#each (mode === "recent" ? clips.slice(0, 2) : clips) as clip (clip.id)}
        {@const failed = clip.status === "error"}
        <li
          class="flex items-center gap-3 rounded-[10px] border p-3"
          class:border-line={!failed}
          class:bg-surface-2={!failed}
          class:border-warn={failed}
          class:bg-warn-soft={failed}
        >
          <div class="min-w-0 flex-1">
            {#if onopen}
              <button onclick={() => onopen?.(clip)} class="block w-full truncate text-left text-sm font-medium text-ink hover:text-accent">{clip.filename}</button>
            {:else}<p class="truncate text-sm font-medium text-ink">{clip.filename}</p>{/if}
            <p class="truncate text-[11px]" class:text-warn={failed} class:text-ink-3={!failed}>
              {failed ? clip.error : clip.progress}
            </p>
            {#if shareNote[clip.id]}
              <p class="mt-1 text-[11px] text-ink-2">{shareNote[clip.id]}</p>
            {/if}
          </div>

          {#if clip.status === "queued" || clip.status === "processing"}
            <Spinner class="h-5 w-5 shrink-0 text-accent" />
          {:else if failed && clip.request}
            <button onclick={() => retry(clip)} disabled={retrying !== null} class="btn btn-quiet shrink-0 px-3 text-xs">
              {retrying === clip.id ? "Retrying" : "Try again"}
            </button>
          {:else if clip.status === "done" && clip.outputPath}
            <button
              onclick={() => share(clip)}
              aria-label="Share clip"
              title="Share to another app"
              class="btn btn-quiet h-11 w-11 shrink-0 p-0"
            >
              <svg class="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <path stroke-linecap="round" d="M8.6 10.6 15.4 6.6M8.6 13.4l6.8 4" />
              </svg>
            </button>
            <a
              href="/clips/{clip.outputPath}"
              download={clip.filename}
              aria-label="Download clip"
              title="Save the file"
              class="btn btn-quiet h-11 w-11 shrink-0 p-0"
            >
              <svg class="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 20h16" />
              </svg>
            </a>
          {/if}

          <button
            onclick={() => removeClip(clip.id)}
            aria-label="Remove from list"
            class="h-11 w-8 shrink-0 text-ink-3 hover:text-ink"
          >
            ✕
          </button>
        </li>
      {/each}
    </ul>
    {/if}

    {#if mode === "library"}<p class="mt-3 text-[11px] leading-relaxed text-ink-3">
      Jobs keep running on the server, so you can close the tab. Sharing hands the file to the system share sheet,
      which is how it reaches WhatsApp, Instagram or TikTok. Nothing is posted to an account by this app. Files and
      links die 1 hour after the clip is made.
    </p>{/if}
  </section>
{/if}
