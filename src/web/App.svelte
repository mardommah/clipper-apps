<script lang="ts">
  import { DEFAULT_CUSTOM_CONFIG, type CustomSubtitleConfig, type SubtitleStyle, type WordAnimation, type WordPosition } from "$shared/subtitle-styles";
  import type { Banner } from "$shared/banner";
  import { defaultTexts, refillTexts, sourceCredit, type TextLayer } from "$shared/overlay";
  import { loadSavedStyle } from "./lib/subtitle-style.svelte";
  import { findMoments } from "$shared/moments";
  import type { ViralMoment } from "$shared/transcript-analyzer";
  import type { ClipFormat, ClipPreset, SessionUser, VideoInfo } from "$shared/types";
  import { extractVideoId, formatTime } from "$shared/youtube";
  import Account from "./components/Account.svelte";
  import ClipPresets from "./components/ClipPresets.svelte";
  import ClipButton from "./components/ClipButton.svelte";
  import ClipDetail from "./components/ClipDetail.svelte";
  import FormatSelector from "./components/FormatSelector.svelte";
  import MomentsList from "./components/MomentsList.svelte";
  import OverlayEditor from "./components/OverlayEditor.svelte";
  import MyClips from "./components/MyClips.svelte";
  import Settings from "./components/Settings.svelte";
  import Spinner from "./components/Spinner.svelte";
  import Steps from "./components/Steps.svelte";
  import TimeRangeSelector from "./components/TimeRangeSelector.svelte";
  import Trending from "./components/Trending.svelte";
  import ViralMoments from "./components/ViralMoments.svelte";
  import YouTubePlayer from "./components/YouTubePlayer.svelte";
  import { BUILD_ID } from "$shared/build";
  import { api } from "./lib/api";
  import { clips } from "./lib/clips.svelte";
  import { loadPresets, presets } from "./lib/presets.svelte";

  // null when the server runs with AUTH=off.
  let { user }: { user: SessionUser | null } = $props();

  let url = $state("");
  let error = $state("");
  let videoId = $state<string | null>(null);
  let info = $state<VideoInfo | null>(null);
  let loadingInfo = $state(false);
  let view = $state<"editor" | "clips" | "queue" | "detail" | "settings">("editor");
  let sidebarOpen = $state(true);
  let activeClipId = $state<string | null>(null);
  const activeClip = $derived(clips.find((clip) => clip.id === activeClipId));
  const runningClips = $derived(clips.filter((clip) => clip.status === "queued" || clip.status === "processing"));

  function openClip(id: string) { activeClipId = id; view = "detail"; window.scrollTo({ top: 0 }); }
  function navigate(next: "editor" | "clips" | "queue" | "settings") { view = next; window.scrollTo({ top: 0 }); }

  // Back from YouTube's consent screen (/api/youtube/callback): reopen the clip it started from.
  {
    const params = new URLSearchParams(location.search);
    const returnClip = params.get("clip");
    if (params.has("youtube")) {
      if (returnClip && clips.some((clip) => clip.id === returnClip)) openClip(returnClip);
      history.replaceState(null, "", "/");
    }
  }

  let duration = $state(0);
  let startTime = $state(0);
  let endTime = $state(0);
  let currentTime = $state(0);

  let format = $state<ClipFormat>("landscape");
  let cropX = $state(0.5);
  let speed = $state(1);
  let subtitleDelay = $state(0);
  let autoFrame = $state(true);
  let subtitleLang = $state("none");
  let subtitleStyle = $state<SubtitleStyle>("karaoke");
  let customConfig = $state<CustomSubtitleConfig>({ ...DEFAULT_CUSTOM_CONFIG });
  let wordAnimation = $state<WordAnimation>("none");
  let wordPosition = $state<WordPosition>("center");
  let banner = $state<Banner | null>(null);
  let texts = $state<TextLayer[]>(defaultTexts(""));
  /** Text layer open in the Text step (dragged in the preview). */
  let selectedText = $state("");
  /** Title of the last picked chapter/moment; becomes the headline until the user types one. */
  let momentTitle = $state("");
  let headlineEdited = $state(false);

  let tab = $state<"chapters" | "viral">("chapters");
  const EDITOR_STEPS = [
    { id: "range", label: "Range" },
    { id: "format", label: "Format" },
    { id: "subtitles", label: "Subtitles" },
    { id: "text", label: "Text" },
    { id: "create", label: "Create" },
  ];
  let editorStep = $state(0);
  const lastStep = EDITOR_STEPS.length - 1;
  let viral = $state<{
    moments: ViralMoment[];
    loading: boolean;
    loadingText?: string;
    error: string;
    aiMeta?: { model: string; createdAt: number; cached: boolean };
  }>({
    moments: [],
    loading: false,
    error: "",
  });

  let aiEnabled = $state(false);
  /** Set when the server binary is from another build than this page (see shared/build.ts). */
  let serverBuild = $state("");
  let trendingEnabled = $state(false);
  let autoFrameEnabled = $state(false);
  let youtubeEnabled = $state(false);
  // A saved custom style becomes the default style for this account.
  loadSavedStyle().then((saved) => {
    if (!saved) return;
    customConfig = { ...DEFAULT_CUSTOM_CONFIG, ...saved };
    subtitleStyle = "custom";
  });

  loadPresets();

  /** Settings a preset saves; range, crop position, delay and headline stay per video. */
  const presetSettings = $derived<Omit<ClipPreset, "name">>({
    format, autoFrame, speed, subtitles: subtitleLang !== "none", subtitleStyle, customSubtitleConfig: customConfig,
    wordAnimation, wordPosition, banner, texts,
  });

  function applyPreset(p: ClipPreset) {
    ({ format, autoFrame, speed, subtitleStyle, wordAnimation, wordPosition, banner } = p);
    customConfig = { ...p.customSubtitleConfig };
    // Languages are per video: keep the picked one, else the first transcript this video has.
    if (!p.subtitles) subtitleLang = "none";
    else if (subtitleLang === "none") subtitleLang = info?.downloadedSubtitles[0] ?? info?.subtitleLanguages[0] ?? "none";
    // Layout comes from the preset, credit and headline from this video. Presets from before text layers only knew source on/off.
    const headline = texts.find((t) => t.role === "headline")?.text ?? "";
    const layout = p.texts ?? defaultTexts("").filter((t) => p.source || t.role !== "source");
    texts = refillTexts(layout, info?.channel ?? "", headline);
  }

  api.features().then(
    (f) => {
      aiEnabled = f.ai;
      trendingEnabled = f.trending;
      autoFrameEnabled = f.autoFrame;
      youtubeEnabled = f.youtubeUpload;
      // Older servers don't report a build at all: that is a mismatch too.
      if (BUILD_ID !== "dev" && f.build !== "dev" && f.build !== BUILD_ID) serverBuild = f.build ?? "older build";
    },
    () => {}
  );

  function submitUrl(e: SubmitEvent) {
    e.preventDefault();
    const id = extractVideoId(url);
    if (!id) {
      error = "Invalid YouTube URL. Please enter a valid YouTube video link.";
      return;
    }
    openVideo(id);
  }

  /** From the URL box or a trending card. */
  async function openVideo(id: string) {
    error = "";
    url = `https://www.youtube.com/watch?v=${id}`;
    window.scrollTo({ top: 0 });

    view = "editor";
    videoId = id;
    info = null;
    duration = startTime = endTime = currentTime = 0;
    subtitleLang = "none";
    cropX = 0.5;
    subtitleDelay = 0; // caption timing is per video
    // Same text layout on the next video; credit and headline are per video.
    texts = refillTexts(texts, "", "");
    momentTitle = "";
    headlineEdited = false;
    tab = "chapters";
    editorStep = 0;
    viral = { moments: [], loading: false, error: "" };

    loadingInfo = true;
    try {
      const result = await api.videoInfo(id);
      if (videoId === id) {
        info = result;
        for (const t of texts) if (t.role === "source") t.text = sourceCredit(result.channel ?? "");
        // Fallback when the embed can't report a duration (embedding disabled, blocked by an extension).
        if (duration === 0 && result.duration > 0) duration = endTime = result.duration;
        // No chapters → replay data / transcript are the only sources of moments; run right away.
        if (result.chapters.length === 0 && (result.downloadedSubtitles.length > 0 || result.heatmap.length > 0)) {
          tab = "viral";
          analyzeViral(result.downloadedSubtitles[0] ?? null);
        }
      }
    } catch (err) {
      // Player still works without metadata; chapters/subtitles just stay empty.
      error = (err as Error).message;
    } finally {
      loadingInfo = false;
    }
  }

  function selectRange(start: number, end: number, title: string) {
    startTime = start;
    endTime = end;
    momentTitle = title;
    if (!headlineEdited) for (const t of texts) if (t.role === "headline") t.text = title;
  }

  /** lang = null → replay heatmap only (video has no transcript). */
  async function analyzeViral(lang: string | null) {
    if (!videoId || !info) return;
    viral = { moments: [], loading: true, error: "" };
    try {
      const srt = lang ? (await api.transcript(videoId, lang)).srt : null;
      if (lang && !srt && info.heatmap.length === 0) {
        viral.error = "No subtitles available for this language";
        return;
      }
      viral.moments = findMoments({
        srt,
        heatmap: info.heatmap,
        duration: info.duration,
        preferShort: format === "shorts",
      });
      if (viral.moments.length === 0) viral.error = "No strong viral moments found";
    } catch (err) {
      viral.error = err instanceof Error ? err.message : "Analysis failed";
    } finally {
      viral.loading = false;
    }
  }

  /** Server analyses in the background; poll until done (hour-long transcripts take ~1 min). */
  /** fresh = bypass the server cache and pay for a new analysis. */
  async function analyzeAi(lang: string, fresh = false) {
    if (!videoId) return;
    const id = videoId;
    viral = { moments: [], loading: true, loadingText: "AI is reading the transcript (up to ~1-2 min)...", error: "" };
    try {
      let sawPending = false;
      for (let i = 0; i < 100 && videoId === id; i++) {
        // Only the first call may start a fresh run; follow-up polls just read its status.
        const res = await api.aiMoments({ videoId: id, lang, preferShort: format === "shorts", fresh: fresh && i === 0 });
        if (res.status === "pending") sawPending = true;
        if (res.status === "done") {
          viral.moments = res.moments;
          viral.aiMeta = { model: res.model, createdAt: res.createdAt, cached: !sawPending };
          if (res.moments.length === 0) viral.error = "AI found no strong moments";
          return;
        }
        if (res.status === "error") throw new Error(res.error);
        await new Promise((r) => setTimeout(r, 3000));
      }
      throw new Error("AI analysis timed out");
    } catch (err) {
      if (videoId === id) viral.error = err instanceof Error ? err.message : "AI analysis failed";
    } finally {
      if (videoId === id) viral.loading = false;
    }
  }

  const clipsLabel = $derived(
    clips.length === 0
      ? "no clips yet"
      : `${clips.filter((c) => c.status === "done").length} ready · ${
          clips.filter((c) => c.status === "queued" || c.status === "processing").length
        } running`
  );
  const clipLabel = $derived(
    `${format === "shorts" ? "Shorts 720x1280" : "Landscape 1920x1080"}${
      subtitleLang === "none" ? "" : ` · ${subtitleLang} subtitles`
    }${speed === 1 ? "" : ` · ${speed}x`}`
  );
  const rangeLabel = $derived(`${formatTime(startTime)} -> ${formatTime(endTime)} · ${formatTime(endTime - startTime)}`);
  /** "Create" step: [label, value, step to edit it]. */
  const summary = $derived<[string, string, number][]>([
    ["Range", rangeLabel, 0],
    ["Format", format === "shorts" ? `Shorts 720x1280${banner ? `, banner ${banner.ratio}` : ""}` : "Landscape 1920x1080", 1],
    ...(format === "shorts" ? [["Framing", autoFrameEnabled && autoFrame ? "Follow faces" : `Manual, ${Math.round(cropX * 100)}%`, 1] as [string, string, number]] : []),
    ["Speed", `${speed}x`, 1],
    ["Subtitles", subtitleLang === "none" ? "None" : `${subtitleLang}, ${subtitleStyle}${wordAnimation === "none" ? "" : `, word by word (${wordAnimation}, ${wordPosition})`}`, 2],
    ["Text", texts.filter((t) => t.text.trim()).map((t) => ({ source: "Source credit", headline: "Headline", text: "Text" })[t.role]).join(" + ") || "None", 3],
  ]);

  const tabClass = (active: boolean) =>
    `flex-1 rounded-md px-2 py-2 text-sm transition-colors ${
      active ? "bg-surface-2 font-semibold text-ink" : "text-ink-3 hover:text-ink-2"
    }`;
</script>

{#snippet buildWarning()}
  {#if serverBuild}
    <p role="alert" class="card mb-4 border-warn bg-warn-soft p-3 text-xs text-warn">
      The server is running a different build than this page (server <span class="font-mono">{serverBuild}</span>, page <span class="font-mono">{BUILD_ID}</span>), so new features fail. Reload the page; if this stays, restart the clipper service on the server after <span class="font-mono">make compile</span>.
    </p>
  {/if}
{/snippet}


<div class="min-h-dvh lg:flex">
  <!-- Sticky at viewport height so the account block stays on screen on long pages. Scroll only when open: the collapsed avatar menu pops out sideways and overflow would clip it. -->
  <aside id="desktop-sidebar" class="hidden shrink-0 flex-col border-r border-line bg-surface py-5 lg:sticky lg:top-0 lg:flex lg:h-dvh {sidebarOpen ? 'w-[224px] overflow-y-auto px-3' : 'w-16 px-2'}">
    <div class="flex items-center {sidebarOpen ? 'justify-between' : 'justify-center'}">
      {#if sidebarOpen}<button onclick={() => navigate("editor")} class="flex items-center gap-2 px-2 text-left text-lg font-semibold"><span class="h-5 w-[3px] bg-accent"></span>Clipper</button>{/if}
      <button onclick={() => (sidebarOpen = !sidebarOpen)} aria-controls="desktop-sidebar" aria-expanded={sidebarOpen} aria-label={sidebarOpen ? "Minimize sidebar" : "Expand sidebar"} title={sidebarOpen ? "Minimize sidebar" : "Expand sidebar"} class="flex h-10 w-10 items-center justify-center rounded-lg text-lg text-ink-3 hover:bg-surface-2 hover:text-ink">{sidebarOpen ? "‹" : "›"}</button>
    </div>
    <nav aria-label="Main navigation" class="mt-10 space-y-1">
      <button onclick={() => navigate("editor")} aria-label="Editor" aria-current={view === "editor" ? "page" : undefined} title={sidebarOpen ? undefined : "Editor"} class:nav-active={view === "editor"} class="nav-item gap-3 {sidebarOpen ? '' : 'justify-center !px-0'}">
        <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M8 4v16M8 9h13" /></svg>
        {#if sidebarOpen}<span>Editor</span>{/if}
      </button>
      <button onclick={() => navigate("clips")} aria-label="Clips" aria-current={view === "clips" || view === "detail" ? "page" : undefined} title={sidebarOpen ? undefined : "Clips"} class:nav-active={view === "clips" || view === "detail"} class="nav-item gap-3 {sidebarOpen ? '' : 'justify-center !px-0'}">
        <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m10 8 6 4-6 4z" /></svg>
        {#if sidebarOpen}<span>Clips</span>{/if}
      </button>
      <button onclick={() => navigate("queue")} aria-label="Queue" aria-current={view === "queue" ? "page" : undefined} title={sidebarOpen ? undefined : "Queue"} class:nav-active={view === "queue"} class="nav-item gap-3 {sidebarOpen ? '' : 'justify-center !px-0'}">
        <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></svg>
        {#if sidebarOpen}<span>Queue</span>{#if runningClips.length}<span class="ml-auto font-mono text-xs">{runningClips.length}</span>{/if}{/if}
      </button>
      <button onclick={() => navigate("settings")} aria-label="Settings" aria-current={view === "settings" ? "page" : undefined} title={sidebarOpen ? undefined : "Settings"} class:nav-active={view === "settings"} class="nav-item gap-3 {sidebarOpen ? '' : 'justify-center !px-0'}">
        <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
        {#if sidebarOpen}<span>Settings</span>{/if}
      </button>
    </nav>
    {#if sidebarOpen}<div class="mt-10 border-t border-line pt-5">
      <p class="panel-label mb-3 px-2">Recent</p>
      {#each clips.slice(0, 3) as clip (clip.id)}
        <button onclick={() => openClip(clip.id)} class="block w-full rounded-lg px-2 py-2 text-left hover:bg-surface-2">
          <span class="block truncate text-xs text-ink">{clip.filename}</span>
          <span class="font-mono text-[10px] text-ink-3">{clip.label}</span>
        </button>
      {/each}
    </div>
    <p class="mt-auto border-t border-line px-2 pt-5 text-[11px] leading-relaxed text-ink-3">Encoding on the home PC<br />One job at a time · files kept 1 hour</p>{/if}
    {#if user}<div class="{sidebarOpen ? 'mt-4 border-t border-line pt-4' : 'mt-auto flex justify-center'}"><Account {user} variant={sidebarOpen ? "inline" : "menu-up"} /></div>{/if}
  </aside>

  <div class="flex min-h-dvh min-w-0 flex-1 flex-col">
    <header class="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur lg:hidden">
      <div class="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <button onclick={() => navigate("editor")} class="flex items-center gap-2 text-[17px] font-semibold"><span class="h-4 w-[3px] bg-accent"></span>Clipper</button>
        <div class="flex items-center gap-2">
          {#if view === "editor" && videoId}
            <button onclick={() => { videoId = null; info = null; }} class="text-xs font-medium text-ink-2">New video</button>
          {:else}
            <span class="font-mono text-[11px] text-ink-3">{clipsLabel}</span>
          {/if}
          {#if user}<Account {user} />{/if}
        </div>
      </div>
      <nav aria-label="Main navigation" class="mx-auto flex w-full max-w-6xl gap-1 px-4 pb-2">
        <button onclick={() => navigate("editor")} aria-current={view === "editor" ? "page" : undefined} class="flex-1 rounded-lg px-2 py-2 text-sm {view === 'editor' ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-3'}">Editor</button>
        <button onclick={() => navigate("clips")} aria-current={view === "clips" || view === "detail" ? "page" : undefined} class="flex-1 rounded-lg px-2 py-2 text-sm {view === 'clips' || view === 'detail' ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-3'}">Clips</button>
        <button onclick={() => navigate("queue")} aria-current={view === "queue" ? "page" : undefined} class="flex-1 rounded-lg px-2 py-2 text-sm {view === 'queue' ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-3'}">Queue{runningClips.length ? ` · ${runningClips.length}` : ""}</button>
        <button onclick={() => navigate("settings")} aria-current={view === "settings" ? "page" : undefined} class="flex-1 rounded-lg px-2 py-2 text-sm {view === 'settings' ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-3'}">Settings</button>
      </nav>
    </header>
    {#if view === "editor"}
      <header class="hidden border-b border-line bg-bg/95 sm:block lg:sticky lg:top-0 lg:z-20">
        <div class="mx-auto w-full max-w-6xl px-4 py-2 sm:py-3">
          <form onsubmit={submitUrl} class="hidden gap-2 sm:flex">
            <label for="url" class="sr-only">YouTube video link</label>
            <input id="url" type="text" inputmode="url" bind:value={url} placeholder="youtube.com/watch?v=..." class="field min-w-0 flex-1 font-mono text-sm" />
            <button disabled={loadingInfo} class="btn btn-quiet shrink-0">{loadingInfo ? "Loading" : "Load video"}</button>
          </form>
          {#if error}<p role="alert" class="mt-2 text-xs text-warn">{error}</p>{/if}
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-3 sm:py-5" class:pb-24={Boolean(videoId && duration > 0)}>
        {@render buildWarning()}
        {#if !videoId}
          <div class="timeline-motif mb-3" aria-hidden="true"></div>
          <section class="max-w-xl py-1 sm:py-10">
            <h1 class="text-2xl font-semibold sm:text-3xl">Paste a YouTube link</h1>
            <p class="mt-2 text-sm leading-relaxed text-ink-2">Trim it, burn subtitles, export as Shorts or landscape.</p>
            <form onsubmit={submitUrl} class="mt-6 space-y-3 sm:hidden">
              <label for="mobile-url" class="sr-only">YouTube video link</label>
              <input id="mobile-url" type="text" inputmode="url" bind:value={url} placeholder="youtube.com/watch?v=..." class="field font-mono text-sm" />
              <button disabled={loadingInfo} class="btn btn-primary w-full">{loadingInfo ? "Loading" : "Load video"}</button>
            </form>
          </section>
          <MyClips mode="recent" onopen={(clip) => openClip(clip.id)} />
          {#if trendingEnabled}<Trending onpick={openVideo} />{/if}
        {:else}
          {#key videoId}
            <Steps steps={EDITOR_STEPS} bind:current={editorStep} />
            <div class="grid gap-5 md:grid-cols-[minmax(0,1fr)_280px] md:items-start lg:grid-cols-[minmax(0,1fr)_340px]">
              <!-- The player stays on every step: range, framing and subtitles all preview in it. -->
              <div class="min-w-0 space-y-5">
                {#if info?.title}<h2 class="truncate text-[15px] font-medium text-ink">{info.title}</h2>{/if}
                <div class="overflow-hidden rounded-[10px] bg-surface p-2 sm:p-3"><YouTubePlayer {videoId} {startTime} {endTime} {currentTime} {format} {subtitleLang} {subtitleStyle} customConfig={customConfig} {cropX} {speed} {subtitleDelay} {wordAnimation} {wordPosition} bind:texts bind:selectedId={selectedText} editText={editorStep === 3} banner={format === "shorts" ? banner : null} following={autoFrameEnabled && autoFrame} onready={(d) => (duration = endTime = d)} ontimeupdate={(t) => (currentTime = t)} /></div>
                {#if duration > 0 && editorStep === 0}
                  <section class="border-b border-line pb-5">
                    <div class="mb-3 flex items-center justify-between gap-3"><h3 class="panel-label">Clip range</h3><span class="font-mono text-xs text-ink-2">{rangeLabel}</span></div>
                    <TimeRangeSelector bind:startTime bind:endTime {duration} {currentTime} />
                    <p class="mt-3 text-xs text-ink-3">Drag the red handles, or pick a moment.</p>
                  </section>
                {/if}
              </div>
              <aside class="min-w-0 space-y-5">
                {#if editorStep === 0}
                  <section>
                    <div class="mb-3 flex gap-1 rounded-lg bg-surface-2/60 p-1">
                      <button onclick={() => (tab = "chapters")} class={tabClass(tab === "chapters")}>Chapters</button>
                      <button onclick={() => (tab = "viral")} class={tabClass(tab === "viral")}>Viral moments</button>
                    </div>
                    {#if loadingInfo}<div class="py-4 text-center text-ink-3"><Spinner class="mx-auto mb-2 h-6 w-6 text-accent" /><p class="text-sm">Reading chapters and captions...</p></div>
                    {:else if tab === "chapters"}<MomentsList chapters={info?.chapters ?? []} onselect={selectRange} />
                    {:else}<ViralMoments {...viral} availableLanguages={info?.subtitleLanguages ?? []} downloadedSubtitles={info?.downloadedSubtitles ?? []} hasHeatmap={(info?.heatmap.length ?? 0) > 0} {aiEnabled} onanalyzeai={analyzeAi} onanalyze={analyzeViral} onselect={selectRange} />{/if}
                  </section>
                {:else if editorStep === 1 || editorStep === 2}
                  <section>
                    <h3 class="panel-label mb-3">{editorStep === 1 ? "Format and framing" : "Subtitles"}</h3>
                    {#if editorStep === 1 && presets.list.length}
                      <div class="mb-5 border-b border-line pb-5"><h4 class="mb-2 text-xs text-ink-3">Start from a preset</h4><ClipPresets mode="apply" current={presetSettings} onapply={applyPreset} /></div>
                    {/if}
                    <FormatSelector part={editorStep === 1 ? "format" : "subtitles"} bind:banner bind:format bind:subtitleLang bind:subtitleStyle bind:customConfig bind:wordAnimation bind:wordPosition bind:cropX bind:autoFrame bind:speed bind:subtitleDelay {autoFrameEnabled} availableLanguages={info?.subtitleLanguages ?? []} />
                  </section>
                {:else if editorStep === 3}
                  <section>
                    <h3 class="panel-label mb-3">Text on video</h3>
                    <OverlayEditor bind:texts bind:selectedId={selectedText} bind:headlineEdited channel={info?.channel ?? ""} {momentTitle} isShorts={format === "shorts"} />
                  </section>
                {:else}
                  <section class="card p-4">
                    <h3 class="panel-label mb-3">Ready to create</h3>
                    <dl class="space-y-2 text-sm">
                      {#each summary as [label, value, step] (label)}
                        <div class="flex items-baseline justify-between gap-3 border-b border-line pb-2 last:border-0">
                          <dt class="text-ink-3">{label}</dt>
                          <dd class="min-w-0 truncate text-right text-ink">{value} <button onclick={() => (editorStep = step)} class="ml-1 text-xs text-accent underline-offset-2 hover:underline">Edit</button></dd>
                        </div>
                      {/each}
                    </dl>
                  </section>
                  <section class="card p-4">
                    <h3 class="panel-label mb-3">Presets</h3>
                    <ClipPresets mode="save" current={presetSettings} onapply={applyPreset} />
                  </section>
                {/if}
              </aside>
            </div>
          {/key}
        {/if}
      </main>
      {#if videoId && duration > 0}
        <div class="sticky bottom-0 z-20 border-t border-line bg-surface/95 pb-safe backdrop-blur">
          <div class="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3">
            <button onclick={() => (editorStep = Math.max(0, editorStep - 1))} disabled={editorStep === 0} class="btn btn-quiet shrink-0">Previous</button>
            <div class="hidden min-w-0 flex-1 sm:block"><p class="truncate text-sm text-ink">{clipLabel}</p><p class="truncate font-mono text-[11px] text-ink-3">{rangeLabel}</p></div>
            {#if editorStep < lastStep}
              <button onclick={() => (editorStep += 1)} class="btn btn-primary ml-auto flex-1 sm:w-auto sm:min-w-[200px] sm:flex-none">Next: {EDITOR_STEPS[editorStep + 1].label}</button>
            {:else}
              <ClipButton class="ml-auto flex-1 sm:w-auto sm:min-w-[260px] sm:flex-none" onstarted={(clip) => openClip(clip.id)} request={{ videoId, startTime, endTime, format, cropX, speed, subtitleDelay, autoFrame: autoFrameEnabled && autoFrame, subtitleLang, subtitleStyle, customSubtitleConfig: customConfig, wordAnimation, wordPosition, texts, banner: format === "shorts" && banner ? banner : undefined }} />
            {/if}
          </div>
        </div>
      {/if}
    {:else}
      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {@render buildWarning()}
        {#if view === "detail" && activeClip}
          <ClipDetail clip={activeClip} {youtubeEnabled} {aiEnabled} onback={() => navigate("clips")} onqueue={() => navigate("editor")} />
        {:else if view === "settings"}
          <Settings />
        {:else if view === "queue"}
          <div class="mb-6 flex items-center justify-between"><h1 class="text-2xl font-semibold">Queue</h1><span class="font-mono text-xs text-ink-3">{runningClips.length} running</span></div>
          {#if runningClips.length}
            {#each runningClips as clip (clip.id)}<button onclick={() => openClip(clip.id)} class="card mb-3 block w-full p-4 text-left"><span class="block truncate text-sm font-medium">{clip.filename}</span><span class="mt-1 block text-xs text-ink-2">{clip.progress}</span></button>{/each}
          {:else}<p class="card p-6 text-sm text-ink-2">No jobs running. Paste a YouTube link to create a clip.</p>{/if}
        {:else}
          <div class="mb-5 flex items-center justify-between"><h1 class="text-2xl font-semibold">Clips</h1><span class="font-mono text-xs text-ink-3">{clipsLabel}</span></div>
          <p class="card mb-5 p-4 text-xs text-ink-2">Files are removed from the server 1 hour after they finish.</p>
          <MyClips onopen={(clip) => openClip(clip.id)} />
        {/if}
      </main>
    {/if}
    <footer class="mx-auto w-full max-w-6xl px-4 py-8 text-xs text-ink-3">Personal use only. Finished clips are deleted from the server 1 hour after they are made.</footer>
  </div>
</div>
