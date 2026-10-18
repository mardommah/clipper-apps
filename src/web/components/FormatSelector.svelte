<script lang="ts">
  import type { CustomSubtitleConfig, SubtitleStyle, WordAnimation, WordPosition } from "$shared/subtitle-styles";
  import { BANNER_RATIOS, DEFAULT_BANNER, type Banner, type BannerRatio } from "$shared/banner";
  import { CLIP_SPEEDS, type ClipFormat } from "$shared/types";
  import { langLabel } from "../lib/lang";
  import SubtitleStyleSelector from "./SubtitleStyleSelector.svelte";

  interface Props {
    format: ClipFormat;
    subtitleLang: string;
    subtitleStyle: SubtitleStyle;
    customConfig: CustomSubtitleConfig;
    wordAnimation: WordAnimation;
    wordPosition: WordPosition;
    availableLanguages: string[];
    /** Shorts crop centre, 0..1 of frame width. */
    cropX: number;
    autoFrame: boolean;
    /** Server can detect faces (Python + OpenCV installed). */
    autoFrameEnabled: boolean;
    speed: number;
    /** Seconds; positive shows subtitles later. */
    subtitleDelay: number;
    /** Shorts: gradient background with the video in a box; null = video fills the frame. */
    banner: Banner | null;
    /** Editor step: format/framing/speed, or subtitles. */
    part: "format" | "subtitles";
  }

  let {
    format = $bindable(),
    subtitleLang = $bindable(),
    subtitleStyle = $bindable(),
    customConfig = $bindable(),
    wordAnimation = $bindable(),
    wordPosition = $bindable(),
    availableLanguages,
    cropX = $bindable(),
    autoFrame = $bindable(),
    autoFrameEnabled,
    speed = $bindable(),
    subtitleDelay = $bindable(),
    banner = $bindable(),
    part,
  }: Props = $props();

  const DELAY_LIMIT = 5;
  const nudgeDelay = (by: number) =>
    (subtitleDelay = Math.max(-DELAY_LIMIT, Math.min(DELAY_LIMIT, Math.round((subtitleDelay + by) * 10) / 10)));
  const delayLabel = $derived(`${subtitleDelay > 0 ? "+" : ""}${subtitleDelay.toFixed(1)} s`);

  const following = $derived(autoFrameEnabled && autoFrame);

  // Colours survive switching the banner off and on again.
  let bannerColours = $state({ top: banner?.top ?? DEFAULT_BANNER.top, bottom: banner?.bottom ?? DEFAULT_BANNER.bottom });
  const pickRatio = (ratio: BannerRatio | null) => (banner = ratio ? { ratio, ...bannerColours } : null);
  const setColour = (key: "top" | "bottom", value: string) => {
    bannerColours[key] = value;
    if (banner) banner = { ...banner, [key]: value };
  };

  const FORMATS = [
    { value: "landscape", label: "Landscape", detail: "1920x1080", shape: "w-7 h-4" },
    { value: "shorts", label: "Shorts", detail: "720x1280", shape: "w-4 h-7" },
  ] as const;
</script>

<div class="space-y-4">
  {#if part === "format"}
  <div class="grid grid-cols-2 gap-3">
    {#each FORMATS as f (f.value)}
      {@const selected = format === f.value}
      <button onclick={() => (format = f.value)} class="pick p-4" class:pick-on={selected}>
        <span class="flex flex-col items-center gap-2">
          <span
            class="{f.shape} rounded-[3px] border-[1.5px]"
            class:border-accent={selected}
            class:border-ink-3={!selected}
          ></span>
          <span class="text-sm font-medium text-ink">{f.label}</span>
          <span class="font-mono text-[11px] text-ink-2">{f.detail}</span>
        </span>
      </button>
    {/each}
  </div>

  {#if format === "shorts"}
    <div class="space-y-2">
      <span class="block text-xs text-ink-3">Framing</span>
      {#if autoFrameEnabled}
        <div class="grid grid-cols-2 gap-2">
          {#each [{ on: true, label: "Follow faces" }, { on: false, label: "Manual" }] as option (option.label)}
            <button
              onclick={() => (autoFrame = option.on)}
              aria-pressed={autoFrame === option.on}
              class="pick px-2 py-2 text-xs"
              class:pick-on={autoFrame === option.on}
              class:font-semibold={autoFrame === option.on}
              class:text-ink={autoFrame === option.on}
              class:text-ink-2={autoFrame !== option.on}
            >
              {option.label}
            </button>
          {/each}
        </div>
      {/if}
      <label class="block">
        <span class="mb-1 flex justify-between text-xs text-ink-2">
          <span>{following ? "Position when no face is found" : "Crop position"}</span>
          <span class="font-mono">{Math.round(cropX * 100)}%</span>
        </span>
        <input type="range" min={0} max={1} step={0.01} bind:value={cropX} class="h-8 w-full accent-accent" />
      </label>
      {#if following}
        <p class="text-xs text-ink-3">The crop follows the main person as they move and reframes on camera cuts. The server scans the range first; the preview follows faces once that is done.</p>
      {/if}
    </div>

    <div class="space-y-2">
      <span class="block text-xs text-ink-3">Banner background</span>
      <div class="grid grid-cols-5 gap-1.5">
        {#each [null, ...Object.keys(BANNER_RATIOS) as BannerRatio[]] as ratio (ratio ?? "off")}
          {@const on = (banner?.ratio ?? null) === ratio}
          <button
            onclick={() => pickRatio(ratio)}
            aria-pressed={on}
            class="pick px-1 py-2 text-xs {ratio ? 'font-mono' : ''}"
            class:pick-on={on}
            class:text-ink={on}
            class:text-ink-2={!on}
          >
            {ratio ?? "Off"}
          </button>
        {/each}
      </div>
      {#if banner}
        <div class="grid grid-cols-2 gap-2">
          {#each [["top", "Top colour"], ["bottom", "Bottom colour"]] as const as [key, label] (key)}
            <label class="flex items-center gap-2 text-xs text-ink-2">
              <input type="color" value={banner[key]} oninput={(e) => setColour(key, e.currentTarget.value)} class="h-9 w-11 shrink-0 cursor-pointer rounded border border-line bg-transparent" />
              {label}
            </label>
          {/each}
        </div>
        <p class="text-xs text-ink-3">The video sits in a {banner.ratio} box in the middle; texts set to "Above video" or "Below video" go on the bands. Same colour twice = solid.</p>
      {/if}
    </div>
  {/if}

  <div>
    <span class="mb-2 block text-xs text-ink-3">Speed</span>
    <div class="grid grid-cols-6 gap-1.5">
      {#each CLIP_SPEEDS as s (s)}
        <button
          onclick={() => (speed = s)}
          aria-pressed={speed === s}
          class="pick px-1 py-2 font-mono text-xs"
          class:pick-on={speed === s}
          class:text-ink={speed === s}
          class:text-ink-2={speed !== s}
        >
          {s}x
        </button>
      {/each}
    </div>
    {#if speed !== 1}
      <p class="mt-2 text-xs text-ink-3">Video and audio play at {speed}x. The preview plays at the same speed.</p>
    {/if}
  </div>

  {:else}
  <label class="block">
    <span class="mb-2 block text-xs text-ink-3">Subtitles</span>
    <select bind:value={subtitleLang} class="field py-2.5 text-sm">
      <option value="none">No subtitles</option>
      {#each availableLanguages as lang (lang)}
        <option value={lang}>{langLabel(lang)}{langLabel(lang) === lang ? "" : ` (${lang})`}</option>
      {/each}
    </select>
  </label>

  {#if subtitleLang !== "none"}
    <div>
      <span class="mb-1 flex justify-between text-xs text-ink-3">
        <span>Subtitle timing</span>
        <span class="font-mono text-ink-2">{delayLabel}</span>
      </span>
      <div class="flex items-center gap-2">
        <button onclick={() => nudgeDelay(-0.1)} class="btn btn-quiet shrink-0 px-3" aria-label="Show subtitles 0.1 seconds earlier">-0.1</button>
        <input
          type="range"
          min={-DELAY_LIMIT}
          max={DELAY_LIMIT}
          step={0.1}
          bind:value={subtitleDelay}
          aria-label="Subtitle delay in seconds"
          class="h-8 min-w-0 flex-1 accent-accent"
        />
        <button onclick={() => nudgeDelay(0.1)} class="btn btn-quiet shrink-0 px-3" aria-label="Show subtitles 0.1 seconds later">+0.1</button>
      </div>
      <p class="mt-1 flex justify-between text-xs text-ink-3">
        <span>{subtitleDelay === 0 ? "Matches the video's caption timing." : subtitleDelay > 0 ? "Subtitles appear later." : "Subtitles appear earlier."}</span>
        {#if subtitleDelay !== 0}<button onclick={() => (subtitleDelay = 0)} class="text-accent underline-offset-2 hover:underline">Reset</button>{/if}
      </p>
    </div>
    <SubtitleStyleSelector bind:style={subtitleStyle} bind:customConfig bind:animation={wordAnimation} bind:position={wordPosition} {format} />
  {/if}
  {/if}
</div>
