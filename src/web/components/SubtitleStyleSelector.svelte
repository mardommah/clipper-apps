<script lang="ts">
  import {
    SUBTITLE_STYLES,
    customConfigToPreview,
    type CustomSubtitleConfig,
    type SubtitleStyle,
  } from "$shared/subtitle-styles";
  import type { ClipFormat } from "$shared/types";
  import CustomSubtitleEditor from "./CustomSubtitleEditor.svelte";
  import SubtitlePreview from "./SubtitlePreview.svelte";

  let { style = $bindable(), customConfig = $bindable(), format }: { style: SubtitleStyle; customConfig: CustomSubtitleConfig; format: ClipFormat } =
    $props();

  const keys = Object.keys(SUBTITLE_STYLES) as SubtitleStyle[];
  const isCustom = $derived(style === "custom");
</script>

<div class="space-y-3">
  <span class="block text-xs text-ink-3">Subtitle style</span>

  <div class="grid grid-cols-3 gap-2">
    {#each keys as key (key)}
      <button
        onclick={() => (style = key)}
        class="pick px-2 py-2 text-xs"
        class:pick-on={style === key}
        class:font-semibold={style === key}
        class:text-ink={style === key}
        class:text-ink-2={style !== key}
      >
        {SUBTITLE_STYLES[key].name}
      </button>
    {/each}
  </div>

  <!-- Only the chosen style is previewed: six video frames side by side is noise on a phone. -->
  <div class="overflow-hidden rounded-[10px] border border-line">
    <SubtitlePreview
      preview={isCustom ? customConfigToPreview(customConfig) : SUBTITLE_STYLES[style].preview}
      fontFamily={isCustom ? customConfig.fontFamily : undefined}
      text="This is how your subtitle looks"
    />
    <p class="bg-surface px-3 py-2 text-[11px] text-ink-2">{SUBTITLE_STYLES[style].description}</p>
  </div>

  {#if isCustom}
    <CustomSubtitleEditor bind:config={customConfig} {format} />
  {/if}
</div>
