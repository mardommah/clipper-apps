<script lang="ts">
  import { SUBTITLE_STYLES, customConfigToPreview, endAtNextStart, subtitlePreviewLayout, type CustomSubtitleConfig, type SubtitleStyle, type WordAnimation, type WordPosition } from "$shared/subtitle-styles";
  import { anchorFraction, textLayerCss, type TextLayer } from "$shared/overlay";
  import { bannerBox, cropRatio, SHORTS_H, type Banner } from "$shared/banner";
  import { centerAt, planCrop, type FaceScan } from "$shared/framing";
  import { parseSrt, type TranscriptLine } from "$shared/transcript-analyzer";
  import type { ClipFormat } from "$shared/types";
  import { formatTime } from "$shared/youtube";
  import { untrack } from "svelte";
  import { api } from "../lib/api";
  import SubtitlePreview from "./SubtitlePreview.svelte";

  interface Props {
    videoId: string;
    startTime: number;
    endTime: number;
    currentTime: number;
    format: ClipFormat;
    subtitleLang: string;
    subtitleStyle: SubtitleStyle;
    customConfig: CustomSubtitleConfig;
    /** Shorts crop centre, 0..1 of frame width. */
    cropX: number;
    /** Clip speed; the preview plays at it too. */
    speed: number;
    /** Seconds; positive shows subtitles later. */
    subtitleDelay: number;
    wordAnimation: WordAnimation;
    wordPosition: WordPosition;
    /** Text layers burned over the whole clip. */
    texts: TextLayer[];
    /** Text step: layers can be dragged, the selected one is outlined. */
    editText?: boolean;
    selectedId?: string;
    /** Shorts banner layout, null = video fills the frame. */
    banner: Banner | null;
    /** Shorts + Follow faces: the crop is decided while rendering, the preview only has the fallback. */
    following?: boolean;
    onready?: (duration: number) => void;
    ontimeupdate?: (time: number) => void;
  }

  let { videoId, startTime, endTime, currentTime, format, subtitleLang, subtitleStyle, customConfig, cropX, speed, subtitleDelay, wordAnimation, wordPosition, texts = $bindable(), editText = false, selectedId = $bindable(""), banner, following = false, onready, ontimeupdate }: Props = $props();

  let playerError = $state("");
  let playing = $state(false);
  let videoDuration = $state(0);
  let cues = $state<TranscriptLine[]>([]);
  // Delayed subtitles: the cue shown now is the one due `subtitleDelay` seconds ago.
  const cue = $derived(cues.find((line) => currentTime - subtitleDelay >= line.startTime && currentTime - subtitleDelay < line.endTime));
  let ready = $state(false);
  $effect(() => {
    if (ready) player?.setPlaybackRate?.(speed);
  });
  const preview = $derived(subtitleStyle === "custom" ? customConfigToPreview(customConfig) : SUBTITLE_STYLES[subtitleStyle].preview);
  // "Preview framing": the server scans this exact range; planCrop() then runs here, same as the render.
  let framing = $state<{ key: string; status: "pending" | "done" | "error"; scan?: FaceScan; error?: string } | null>(null);
  const rangeKey = $derived(`${videoId}:${startTime}:${endTime}`);
  const plan = $derived(following && framing?.key === rangeKey && framing.scan ? { keys: planCrop(framing.scan, cropX), fps: framing.scan.fps } : null);
  const center = $derived(
    plan && currentTime >= startTime && currentTime <= endTime ? centerAt(plan.keys, (currentTime - startTime) * plan.fps) : cropX
  );

  async function previewFraming() {
    const key = rangeKey;
    const body = { videoId, startTime, endTime };
    framing = { key, status: "pending" };
    try {
      for (;;) {
        const result = await api.framing(body);
        if (framing?.key !== key) return; // range changed meanwhile; a new preview owns the state
        if (result.status !== "pending") {
          framing = result.status === "done" ? { key, status: "done", scan: result.scan } : { key, status: "error", error: result.error };
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    } catch (err) {
      if (framing?.key === key) framing = { key, status: "error", error: err instanceof Error ? err.message : "Server unreachable" };
    }
  }

  // Follow faces in the editor: scan by itself once the range has stopped changing for a moment.
  // Same 10 min cap as a clip; a freshly opened video spans its whole length until a range is picked.
  const MAX_SCAN_SECONDS = 600;
  const scannable = $derived(endTime > startTime && endTime - startTime <= MAX_SCAN_SECONDS);
  $effect(() => {
    if (format !== "shorts" || !following || !scannable) return;
    if (untrack(() => framing?.key) === rangeKey) return;
    const timer = setTimeout(previewFraming, 1500);
    return () => clearTimeout(timer);
  });

  // The 16:9 player is wider than the crop window (316.05% for 9:16, 177.8% for a 1:1 banner box);
  // slide it so the window matches the server crop.
  const shortsScale = $derived(16 / 9 / cropRatio(banner));
  const playerLeft = $derived.by(() => {
    const half = 0.5 / shortsScale;
    return `${(0.5 - Math.min(1 - half, Math.max(half, center)) * shortsScale) * 100}%`;
  });
  // Banner: the crop window is a box on the 9:16 frame, the rest is the gradient (as bannerFrame()).
  const box = $derived(banner ? bannerBox(banner.ratio) : null);

  // Dragging a text layer: it becomes "custom" at the point it is drawn now, keeping its anchor,
  // then moves by the pointer delta as a fraction of the frame (same fractions the render uses).
  // While dragging, a transparent layer covers the frame: the YouTube iframe would swallow the
  // moves, and pointer capture on the text was dropped right away in Chromium (measured).
  let frameEl: HTMLDivElement;
  let drag = $state<{ id: string; px: number; py: number; x: number; y: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

  function startDrag(e: PointerEvent, layer: TextLayer) {
    selectedId = layer.id;
    const a = anchorFraction(layer, format === "shorts", banner);
    Object.assign(layer, { slot: "custom", x: a.x, y: a.y, align: a.align });
    drag = { id: layer.id, px: e.clientX, py: e.clientY, x: a.x, y: a.y };
  }

  function moveDrag(e: PointerEvent) {
    const layer = drag && texts.find((t) => t.id === drag!.id);
    if (!drag || !layer) return;
    const rect = frameEl.getBoundingClientRect();
    layer.x = clamp(drag.x + (e.clientX - drag.px) / rect.width);
    layer.y = clamp(drag.y + (e.clientY - drag.py) / rect.height);
  }

  /** Arrow keys nudge the selected layer by 1% (5% with Shift), so placing it works without a pointer. */
  function nudge(e: KeyboardEvent, layer: TextLayer) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    const a = anchorFraction(layer, format === "shorts", banner);
    Object.assign(layer, { slot: "custom", x: clamp(a.x + d[0]), y: clamp(a.y + d[1]), align: a.align });
  }
  const layout = $derived(subtitlePreviewLayout(subtitleStyle, format === "shorts", customConfig, wordAnimation, wordPosition));

  $effect(() => {
    const id = videoId;
    const lang = subtitleLang;
    cues = [];
    if (lang === "none") return;
    let cancelled = false;
    api.transcript(id, lang).then(
      ({ srt }) => { if (!cancelled && srt) cues = endAtNextStart(parseSrt(srt)); },
      () => { /* Style preview remains available when the transcript cannot be fetched. */ }
    );
    return () => { cancelled = true; };
  });

  // https://developers.google.com/youtube/iframe_api_reference#onError
  const ERRORS: Record<number, string> = {
    2: "Invalid video id.",
    5: "This video can't be played in the HTML5 player.",
    100: "Video not found or private.",
    101: "The owner doesn't allow this video to be embedded.",
    150: "The owner doesn't allow this video to be embedded.",
  };

  let container: HTMLDivElement;
  let player: any = null;
  let interval: ReturnType<typeof setInterval> | undefined;

  function loadApi(): Promise<void> {
    if (window.YT?.Player) return Promise.resolve();
    return new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = () => resolve();
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    });
  }

  function track() {
    clearInterval(interval);
    interval = setInterval(() => {
      if (!player?.getCurrentTime) return;
      const t = player.getCurrentTime();
      ontimeupdate?.(t);
      // Props are live getters, so this sees the latest endTime.
      if (endTime > 0 && t >= endTime) player.pauseVideo();
    }, 100); // subtitle preview changes line on this tick; 250ms was a visible lag
  }

  function seek(time: number) {
    player?.seekTo?.(time, true);
    ontimeupdate?.(time);
  }

  function togglePlayback() {
    if (!player) return;
    if (playing) player.pauseVideo();
    else {
      if (endTime > 0 && currentTime >= endTime) seek(startTime);
      player.playVideo();
    }
  }

  // Recreate the player only when the video changes.
  $effect(() => {
    const id = videoId;
    let cancelled = false;

    loadApi().then(() => {
      if (cancelled) return;
      // YT replaces the target element with an iframe, so give it a fresh child.
      const target = document.createElement("div");
      target.className = "w-full h-full";
      container.replaceChildren(target);
      player = new window.YT.Player(target, {
        videoId: id,
        width: "100%",
        height: "100%",
        playerVars: { autoplay: 0, modestbranding: 1, rel: 0 },
        events: {
          onReady: (e: any) => {
            const d = e.target.getDuration();
            videoDuration = d;
            ready = true;
            if (d > 0) onready?.(d);
          },
          onError: (e: any) => (playerError = ERRORS[e.data] ?? `Player error ${e.data}.`),
          onStateChange: (e: any) => {
            playing = e.data === window.YT.PlayerState.PLAYING;
            if (playing) track();
            else clearInterval(interval);
          },
        },
      });
    });

    return () => {
      cancelled = true;
      ready = false;
      clearInterval(interval);
      player?.destroy();
      player = null;
    };
  });

  $effect(() => {
    if (startTime > 0) seek(startTime);
  });
</script>

<div
  bind:this={frameEl}
  class="relative mx-auto w-full overflow-hidden rounded-[10px] bg-black {format === 'shorts' ? 'aspect-[9/16] max-w-[360px]' : 'aspect-video'}"
  style:container-type="size"
  style:background={banner ? `linear-gradient(${banner.top}, ${banner.bottom})` : undefined}
>
  <div class="absolute inset-x-0 overflow-hidden" style:top={box ? `${(box.y / SHORTS_H) * 100}%` : "0"} style:height={box ? `${(box.h / SHORTS_H) * 100}%` : "100%"}>
    <div bind:this={container} class="absolute inset-y-0 {format === 'shorts' ? '' : 'inset-x-0'}" style:width={format === "shorts" ? `${shortsScale * 100}%` : undefined} style:left={format === "shorts" ? playerLeft : undefined} style:transition={plan ? "left 100ms linear" : undefined}></div>
  </div>
  <!-- Same numbers as overlayAss(); outline drawn under the fill like libass, box per line like BorderStyle=3. -->
  {#each texts as layer (layer.id)}
    {@const css = textLayerCss(layer, format === "shorts", banner)}
    {#if css.parts.length}
      <div
        class="absolute z-10 w-max leading-tight whitespace-pre-line [paint-order:stroke_fill] {editText ? 'cursor-move touch-none select-none' : 'pointer-events-none'} {editText && selectedId === layer.id ? 'outline-2 outline-offset-2 outline-dashed outline-accent' : ''}"
        style:left={css.left}
        style:top={css.top}
        style:transform={css.transform}
        style:max-width={css.maxWidth}
        style:text-align={css.textAlign}
        style:font-family={css.fontFamily}
        style:font-size={css.fontSize}
        style:font-weight={css.fontWeight}
        style:color={css.color}
        style:-webkit-text-stroke={css.stroke}
        style:text-shadow={css.shadow}
        role="button"
        tabindex={editText ? 0 : -1}
        aria-label={editText ? `Move text: ${layer.text}. Drag, or use the arrow keys.` : undefined}
        aria-hidden={editText ? undefined : "true"}
        onpointerdown={editText ? (e) => startDrag(e, layer) : undefined}
        onpointermove={editText ? moveDrag : undefined}
        onpointerup={() => (drag = null)}
        onfocus={editText ? () => (selectedId = layer.id) : undefined}
        onkeydown={editText ? (e) => nudge(e, layer) : undefined}
      ><span class="[box-decoration-break:clone]" style:background-color={css.box} style:padding={css.box ? `0 ${css.boxPad}` : undefined}>{#each css.parts as part, i (i)}<span style:color={part.highlight ? layer.style.highlight : undefined}>{part.text}</span>{/each}</span></div>
    {/if}
  {/each}
  {#if drag}
    <div class="absolute inset-0 z-20 cursor-move touch-none" aria-hidden="true" onpointermove={moveDrag} onpointerup={() => (drag = null)} onpointercancel={() => (drag = null)} onpointerleave={() => (drag = null)}></div>
  {/if}
  {#if format === "shorts" && following}
    <span class="pointer-events-none absolute bottom-2 right-2 z-10 max-w-[45%] rounded bg-black/70 px-2 py-1 text-right text-[10px] text-white">{plan ? "Framing preview" : "Faces followed in the final clip"}</span>
  {/if}
  {#if subtitleLang !== "none"}
    <SubtitlePreview
      {preview}
      fontFamily={layout.fontFamily}
      fontSize={layout.fontSize}
      bottomPercent={layout.bottomPercent}
      text={cue?.text ?? "This is how your subtitle looks"}
      position={layout.position}
      animation={wordAnimation}
      elapsedMs={cue ? (currentTime - subtitleDelay - cue.startTime) * 1000 : undefined}
      durationMs={cue ? (cue.endTime - cue.startTime) * 1000 : undefined}
      overlay
    />
    {#if !cue}<span class="pointer-events-none absolute top-2 left-2 z-10 rounded bg-black/70 px-2 py-1 text-[10px] text-white" aria-hidden="true">Style preview · sample text</span>{/if}
  {/if}
</div>
{#if format === "shorts"}
  <div class="mx-auto mt-3 flex max-w-[360px] items-center gap-3">
    <button onclick={togglePlayback} class="btn btn-quiet shrink-0" aria-label={playing ? "Pause video preview" : "Play video preview"}>{playing ? "Pause" : "Play"}</button>
    <input
      type="range"
      min={0}
      max={videoDuration || endTime || 1}
      step={0.1}
      value={currentTime}
      oninput={(e) => seek(Number(e.currentTarget.value))}
      aria-label="Video preview position"
      class="min-w-0 flex-1 accent-accent"
    />
    <span class="shrink-0 font-mono text-[11px] text-ink-2">{formatTime(currentTime)}</span>
  </div>
{/if}
{#if format === "shorts" && following}
  {@const current = framing?.key === rangeKey ? framing : null}
  <div class="mx-auto mt-3 max-w-[360px]">
    <p class="text-xs {current?.status === 'error' ? 'text-warn' : 'text-ink-3'}" aria-live="polite">
      {#if current?.status === "error"}{current.error}
      {:else if plan}Following faces: play the range, the preview moves like the final crop.
      {:else if !scannable}Pick a range of 10 minutes or less and the preview follows faces too.
      {:else}Finding faces in this range on the server. The preview follows them once done; the clip reuses the result.{/if}
    </p>
    {#if current?.status === "error"}<button onclick={previewFraming} class="btn btn-quiet mt-2 w-full">Try again</button>{/if}
  </div>
{/if}
{#if playerError}
  <p class="mt-2 text-sm text-warn">
    {playerError} Preview unavailable, but you can still clip using the time inputs below.
  </p>
{/if}
