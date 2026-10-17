<script lang="ts">
  import { GONE, clipUrl, shareClip, type ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";
  import ClipCaption from "./ClipCaption.svelte";
  import Steps from "./Steps.svelte";
  import ThumbnailMaker from "./ThumbnailMaker.svelte";
  import YouTubeUpload from "./YouTubeUpload.svelte";

  let {
    clip,
    onback,
    onqueue,
    youtubeEnabled = false,
    aiEnabled = false,
  }: { clip: ClipEntry; onback: () => void; onqueue: () => void; youtubeEnabled?: boolean; aiEnabled?: boolean } = $props();
  let note = $state("");
  // Finished clip, step by step. Steps that need a feature the server lacks are left out.
  const steps = $derived([
    { id: "result", label: "Result" },
    ...(aiEnabled || youtubeEnabled ? [{ id: "caption", label: "Caption" }] : []),
    { id: "thumbnail", label: "Thumbnail" },
    ...(youtubeEnabled ? [{ id: "upload", label: "Upload" }] : []),
  ]);
  let step = $state(0);
  const stepId = $derived(steps[step]?.id);
  // Another clip opened in the same view: start at its result again.
  $effect.pre(() => {
    void clip.id;
    step = 0;
  });
  const ready = $derived(clip.status === "done" && Boolean(clip.outputPath));
  const minutesLeft = $derived(Math.max(0, Math.ceil((clip.createdAt + 3_600_000 - Date.now()) / 60_000)));

  async function share() {
    note = "";
    try {
      const result = await shareClip(clip);
      if (result === "copied") note = "Link copied. It stops working when the file is deleted.";
    } catch (error) {
      if ((error as Error).name !== "AbortError") note = (error as Error).message;
    }
  }

  async function copyLink() {
    if (!clip.outputPath) return;
    try {
      await navigator.clipboard.writeText(clipUrl(clip));
      note = "Link copied. It stops working when the file is deleted.";
    } catch {
      note = "Clipboard unavailable. Use Share clip or Save to phone.";
    }
  }
</script>

<section class="mx-auto max-w-2xl pb-8">
  <div class="mb-6 flex items-center justify-between gap-3">
    <button onclick={onback} class="btn btn-quiet !min-h-10 px-3" aria-label="Back to clips">← <span class="hidden sm:inline">Clips</span></button>
    <h1 class="min-w-0 flex-1 truncate text-base font-semibold">{ready ? "Clip ready" : clip.status === "error" ? "Clip failed" : "Working on your clip"}</h1>
    {#if ready}<span class="shrink-0 font-mono text-[11px] text-ink-3">deleted in {minutesLeft} min</span>{/if}
  </div>

  {#if ready}
    <Steps {steps} bind:current={step} />
    <!-- Hidden, not unmounted: the thumbnail and caption keep what you picked when you switch steps. -->
    <div class:hidden={stepId !== "result"}>
      <div class="card overflow-hidden bg-black">
        <!-- Captions are burned into the exported video when selected in the editor. -->
        <!-- svelte-ignore a11y_media_has_caption -->
        <video controls playsinline preload="metadata" src="/clips/{clip.outputPath}" class="mx-auto max-h-[55dvh] w-full bg-black"></video>
      </div>
      {#each clip.warnings ?? [] as warning (warning)}
        <p class="card mt-3 border-warn bg-warn-soft p-3 text-xs text-warn">{warning}</p>
      {/each}
      <div class="my-4 flex items-center justify-between gap-3 font-mono text-xs text-ink-2">
        <p class="min-w-0 truncate">{clip.filename}</p>
        <span>{clip.label}</span>
      </div>
      <button onclick={share} class="btn btn-primary w-full">Share clip</button>
      <div class="mt-2 grid grid-cols-2 gap-2">
        <a class="btn btn-quiet" href="/clips/{clip.outputPath}" download={clip.filename}>Save to phone</a>
        <button onclick={copyLink} class="btn btn-quiet">Copy link</button>
      </div>
      <p class="card mt-4 p-4 text-xs leading-relaxed text-ink-2">A copied link works only while the file is on the server. Files are deleted 1 hour after creation. Sharing opens the system share sheet; the app posts only when you press Upload to YouTube.</p>
    </div>
    {#key clip.id}
      {#if aiEnabled || youtubeEnabled}<div class:hidden={stepId !== "caption"}><ClipCaption {clip} {aiEnabled} /></div>{/if}
      <div class:hidden={stepId !== "thumbnail"}><ThumbnailMaker {clip} {aiEnabled} /></div>
      {#if youtubeEnabled}<div class:hidden={stepId !== "upload"}><YouTubeUpload {clip} /></div>{/if}
    {/key}
    <div class="mt-5 flex gap-3">
      <button onclick={() => (step = Math.max(0, step - 1))} disabled={step === 0} class="btn btn-quiet flex-1">Previous</button>
      {#if step < steps.length - 1}
        <button onclick={() => (step += 1)} class="btn btn-primary flex-1">Next: {steps[step + 1].label}</button>
      {:else}
        <button onclick={onback} class="btn btn-primary flex-1">Done</button>
      {/if}
    </div>
  {:else if clip.status === "error"}
    <div class="card border-warn bg-warn-soft p-5">
      <p class="text-sm text-warn">{clip.error ?? "Processing failed."}</p>
      <p class="mt-2 text-xs text-ink-2">
        {clip.error === GONE
          ? "The server deleted this job: jobs and files expire 1 hour after creation. Open the video again and create the clip again."
          : "Check the video link and clip range, then create a new clip."}
      </p>
    </div>
    <button onclick={onqueue} class="btn btn-quiet mt-4 w-full">Back to editor</button>
  {:else}
    <div class="border-b border-line pb-6">
      <div class="flex items-center gap-3">
        <Spinner class="h-5 w-5 shrink-0 text-accent" />
        <p class="text-lg font-medium">{clip.status === "queued" ? "Waiting in queue" : clip.progress}</p>
      </div>
      <p class="mt-3 font-mono text-xs text-ink-3">{clip.label}</p>
      <div class="mt-5 h-1 overflow-hidden rounded-full bg-surface-2"><div class="h-full w-1/3 animate-pulse bg-accent"></div></div>
    </div>
    <div class="mt-5 space-y-3 text-sm text-ink-2">
      <p>Download source</p><p>Fetch subtitles</p><p>Process and encode clip</p><p>Move clip into library</p>
    </div>
    <p class="card mt-6 p-4 text-xs leading-relaxed text-ink-2">Lock your phone if you want. The server keeps encoding. Enable notifications in Clips to hear when the file is ready.</p>
    <button onclick={onqueue} class="btn btn-quiet mt-5 w-full">Queue another clip</button>
  {/if}
  {#if note}<p role="status" class="mt-3 text-xs text-ink-2">{note}</p>{/if}
</section>
