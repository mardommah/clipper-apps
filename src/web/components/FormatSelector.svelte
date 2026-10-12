<script lang="ts">
  import type { CustomSubtitleConfig, SubtitleStyle } from "$shared/subtitle-styles";
  import type { ClipFormat } from "$shared/types";
  import { langLabel } from "../lib/lang";
  import SubtitleStyleSelector from "./SubtitleStyleSelector.svelte";

  interface Props {
    format: ClipFormat;
    subtitleLang: string;
    subtitleStyle: SubtitleStyle;
    customConfig: CustomSubtitleConfig;
    availableLanguages: string[];
    /** Shorts crop centre, 0..1 of frame width. */
    cropX: number;
    autoFrame: boolean;
    /** Server can detect faces (Python + OpenCV installed). */
    autoFrameEnabled: boolean;
  }

  let {
    format = $bindable(),
    subtitleLang = $bindable(),
    subtitleStyle = $bindable(),
    customConfig = $bindable(),
    availableLanguages,
    cropX = $bindable(),
    autoFrame = $bindable(),
    autoFrameEnabled,
  }: Props = $props();

  const following = $derived(autoFrameEnabled && autoFrame);

  const FORMATS = [
    { value: "landscape", label: "Landscape", detail: "1920x1080", shape: "w-7 h-4" },
    { value: "shorts", label: "Shorts", detail: "1080x1920", shape: "w-4 h-7" },
  ] as const;
</script>

<div class="space-y-4">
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
        <p class="text-xs text-ink-3">Faces are found while the clip renders, with one position per camera shot. The preview shows the fallback position.</p>
      {/if}
    </div>
  {/if}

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
    <SubtitleStyleSelector bind:style={subtitleStyle} bind:customConfig {format} />
  {/if}
</div>
