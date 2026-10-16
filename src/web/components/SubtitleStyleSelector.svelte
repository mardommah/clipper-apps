<script lang="ts">
  import {
    SUBTITLE_STYLES,
    WORD_ANIMATIONS,
    customConfigToPreview,
    type CustomSubtitleConfig,
    type SubtitleStyle,
    type WordAnimation,
  } from "$shared/subtitle-styles";
  import type { ClipFormat } from "$shared/types";
  import CustomSubtitleEditor from "./CustomSubtitleEditor.svelte";
  import SubtitlePreview from "./SubtitlePreview.svelte";

  let {
    style = $bindable(),
    customConfig = $bindable(),
    animation = $bindable(),
    format,
  }: { style: SubtitleStyle; customConfig: CustomSubtitleConfig; animation: WordAnimation; format: ClipFormat } = $props();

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
      {animation}
    />
    <p class="bg-surface px-3 py-2 text-[11px] text-ink-2">{SUBTITLE_STYLES[style].description}</p>
  </div>

  <div>
    <span class="block text-xs text-ink-3 mb-2">Word by word</span>
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {#each Object.entries(WORD_ANIMATIONS) as [key, label] (key)}
        <button
          onclick={() => (animation = key as WordAnimation)}
          aria-pressed={animation === key}
          class="pick px-2 py-2 text-xs"
          class:pick-on={animation === key}
          class:text-ink={animation === key}
          class:text-ink-2={animation !== key}
        >
          {label}
        </button>
      {/each}
    </div>
    {#if animation !== "none"}
      <p class="mt-2 text-xs text-ink-3">{animation === "word" ? "Only the spoken word is on screen and pops in." : "Each line builds up one word at a time."} Captions carry no word timing, so words are spread across the line by length.</p>
    {/if}
  </div>

  {#if isCustom}
    <CustomSubtitleEditor bind:config={customConfig} {format} />
  {/if}
</div>
