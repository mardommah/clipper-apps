<script lang="ts" module>
  // Result of the OAuth round trip (?youtube=connected|cancelled|denied|failed). Read at import,
  // before App.svelte clears the URL.
  const returned = new URLSearchParams(location.search).get("youtube");
  const RETURN_ERRORS: Record<string, string> = {
    cancelled: "YouTube connection cancelled.",
    denied: "Upload permission was not granted. Connect again and leave the YouTube box ticked.",
    failed: "Could not connect YouTube. Try again.",
  };
  let returnNotice = returned ? (RETURN_ERRORS[returned] ?? "") : "";
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import type { UploadStatus, YoutubePrivacy } from "$shared/types";
  import { api } from "../lib/api";
  import { setYoutubeId, type ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";

  let { clip, aiEnabled }: { clip: ClipEntry; aiEnabled: boolean } = $props();

  let connected = $state<boolean | null>(null);
  let title = $state("");
  let description = $state("");
  let tags = $state("");
  let privacy = $state<YoutubePrivacy>("private");
  let generating = $state(false);
  let upload = $state<UploadStatus | null>(null);
  let error = $state(returnNotice);
  returnNotice = ""; // show once
  let disposed = false;

  const busy = $derived(upload?.status === "pending");
  const tagList = $derived(tags.split(",").map((t) => t.trim()).filter(Boolean));
  const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong");

  api.youtube().then(
    (r) => (connected = r.connected),
    (err) => (error = errorText(err))
  );

  onMount(() => {
    // An upload may still be running after a reload: pick it back up.
    if (!clip.youtubeId) api.uploadStatus(clip.id).then((s) => s && follow(s), () => {});
    return () => (disposed = true);
  });

  function fail(message: string) {
    error = message;
    // The refresh token died (revoked, or the 7 day Testing limit): show the connect button again.
    if (message.includes("Connect YouTube")) connected = false;
  }

  function follow(status: UploadStatus) {
    if (disposed) return;
    upload = status;
    if (status.status === "done") setYoutubeId(clip.id, status.videoId);
    else if (status.status === "error") fail(status.error);
    else setTimeout(poll, 2000);
  }

  async function poll() {
    if (disposed) return;
    try {
      const status = await api.uploadStatus(clip.id);
      if (status) follow(status);
      else {
        upload = null;
        error = "The upload was interrupted (server restarted). Upload again.";
      }
    } catch {
      setTimeout(poll, 5000); // server unreachable for a moment
    }
  }

  async function generate() {
    generating = true;
    error = "";
    try {
      const meta = await api.clipMetadata(clip.id);
      title = meta.title;
      description = meta.description;
      tags = meta.tags.join(", ");
    } catch (err) {
      error = errorText(err);
    } finally {
      generating = false;
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = "";
    try {
      follow(await api.uploadToYoutube({ jobId: clip.id, title, description, tags: tagList, privacy }));
    } catch (err) {
      fail(errorText(err));
    }
  }

  async function disconnect() {
    error = "";
    try {
      connected = (await api.disconnectYoutube()).connected;
    } catch (err) {
      error = errorText(err);
    }
  }
</script>

<section class="card mt-4 p-4">
  <div class="mb-3 flex items-center justify-between gap-3">
    <h2 class="panel-label">Upload to YouTube</h2>
    {#if connected && !clip.youtubeId && !busy}
      <button onclick={disconnect} class="text-xs text-ink-3 underline underline-offset-2 hover:text-ink">Disconnect</button>
    {/if}
  </div>

  {#if clip.youtubeId}
    <p class="text-sm text-ink">Uploaded to your channel.</p>
    <div class="mt-3 grid grid-cols-2 gap-2">
      <a class="btn btn-primary" href="https://studio.youtube.com/video/{clip.youtubeId}/edit" target="_blank" rel="noopener">Open in Studio</a>
      <a class="btn btn-quiet" href="https://youtu.be/{clip.youtubeId}" target="_blank" rel="noopener">View video</a>
    </div>
    <p class="mt-3 text-xs leading-relaxed text-ink-2">YouTube keeps processing the video for a few minutes. If it stays private, publish it from Studio.</p>
  {:else if busy && upload?.status === "pending"}
    <div class="flex items-center gap-3">
      <Spinner class="h-5 w-5 shrink-0 text-accent" />
      <p class="text-sm text-ink">{upload.progress}</p>
    </div>
    <p class="mt-3 text-xs text-ink-2">The server uploads in the background. You can leave this page.</p>
  {:else if connected === null && !error}
    <Spinner class="h-5 w-5 text-accent" />
  {:else if !connected}
    <p class="text-sm leading-relaxed text-ink-2">Connect your YouTube channel once. Google asks for upload permission only; this app cannot read or delete your videos.</p>
    <a class="btn btn-primary mt-3 w-full" href="/api/youtube/connect?clip={clip.id}">Connect YouTube</a>
  {:else}
    <form onsubmit={submit} class="space-y-3">
      {#if aiEnabled}
        <button type="button" onclick={generate} disabled={generating} class="btn btn-quiet w-full">
          {#if generating}<Spinner class="h-4 w-4 text-accent" /> Writing title and description{:else}Write title and description with AI{/if}
        </button>
      {/if}
      <label class="block">
        <span class="mb-1 flex justify-between text-xs text-ink-2">Title <span class="font-mono text-ink-3">{title.length}/100</span></span>
        <input bind:value={title} required maxlength="100" class="field" placeholder="What happens in this clip" />
      </label>
      <label class="block">
        <span class="mb-1 block text-xs text-ink-2">Description</span>
        <textarea bind:value={description} maxlength="5000" rows="5" class="field resize-y"></textarea>
      </label>
      <label class="block">
        <span class="mb-1 block text-xs text-ink-2">Tags, comma separated</span>
        <input bind:value={tags} class="field" placeholder="podcast, interview" />
      </label>
      <label class="block">
        <span class="mb-1 block text-xs text-ink-2">Visibility</span>
        <select bind:value={privacy} class="field">
          <option value="private">Private</option>
          <option value="unlisted">Unlisted</option>
          <option value="public">Public</option>
        </select>
      </label>
      <button disabled={!title.trim()} class="btn btn-primary w-full">Upload</button>
      <p class="text-xs leading-relaxed text-ink-3">Until Google audits this app's API project, YouTube locks every upload as private; publish it from YouTube Studio. The API allows about 6 uploads a day.</p>
    </form>
  {/if}

  {#if error}<p role="alert" class="mt-3 text-xs text-warn">{error}</p>{/if}
</section>
