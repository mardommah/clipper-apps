<script lang="ts">
  import { formatTime } from "$shared/youtube";
  import type { ClipRequest } from "$shared/types";
  import { startClip, type ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";

  let { request, class: className = "", onstarted }: { request: ClipRequest; class?: string; onstarted?: (clip: ClipEntry) => void } = $props();

  let submitting = $state(false);
  let error = $state("");

  const length = $derived(request.endTime - request.startTime);
  const label = $derived(`Clip ${formatTime(length)} as ${request.format === "shorts" ? "Shorts" : "Landscape"}`);

  async function clip() {
    submitting = true;
    error = "";
    try {
      // Processing runs on the server in the background; progress shows in "My clips".
      const entry = await startClip($state.snapshot(request));
      onstarted?.(entry);
    } catch (err) {
      error = err instanceof Error ? err.message : "Unknown error";
    } finally {
      submitting = false;
    }
  }
</script>

<div class={className}>
  <button onclick={clip} disabled={submitting || length <= 0} class="btn btn-primary w-full text-base">
    {#if submitting}
      <Spinner class="h-5 w-5" /> Sending to the server
    {:else}
      {label}
    {/if}
  </button>
  {#if error}
    <p class="mt-2 text-xs text-warn">{error}</p>
  {/if}
</div>
