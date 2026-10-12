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
  }

  let {
    format = $bindable(),
    subtitleLang = $bindable(),
    subtitleStyle = $bindable(),
    customConfig = $bindable(),
    availableLanguages,
  }: Props = $props();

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
