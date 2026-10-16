<script lang="ts">
  import { WORD_ANIMATION_MS, wordTimings, type SubtitleStyleConfig, type WordAnimation } from "$shared/subtitle-styles";

  interface Props {
    preview: SubtitleStyleConfig["preview"];
    fontFamily?: string;
    text: string;
    class?: string;
    overlay?: boolean;
    position?: "bottom" | "center";
    fontSize?: string;
    bottomPercent?: number;
    animation?: WordAnimation;
    /** Ms into the current cue and its length; omitted = sample text, the reveal replays on a loop. */
    elapsedMs?: number;
    durationMs?: number;
  }

  let { preview, fontFamily, text, class: className = "h-24 pb-3", overlay = false, position = "bottom", fontSize, bottomPercent = 4, animation = "none", elapsedMs, durationMs }: Props = $props();

  // Sample text has no video clock: replay the reveal on a loop so the effect is visible.
  const DEMO_MS = 2400;
  let demoMs = $state(0);
  const demo = $derived(elapsedMs === undefined);
  $effect(() => {
    if (!demo || animation === "none") return;
    const started = performance.now();
    const timer = setInterval(() => (demoMs = (performance.now() - started) % (DEMO_MS + 1200)), 50);
    return () => clearInterval(timer);
  });
  const words = $derived(animation === "none" ? [] : wordTimings(text, demo ? DEMO_MS : (durationMs ?? 0)));
  const clock = $derived(elapsedMs ?? demoMs);
  // "One word": the last word that has started (index into `words`, so the pop restarts per word).
  const current = $derived(words.findLastIndex((w) => w.at >= 0 && clock >= w.at));
</script>

<div
  class="flex justify-center overflow-hidden {overlay ? 'pointer-events-none absolute inset-x-0 z-10 px-3' : `relative items-end bg-surface-2 ${className}`}"
  style:bottom={overlay && position === "bottom" ? `${bottomPercent}%` : undefined}
  style:top={overlay && position === "center" ? "50%" : undefined}
  style:transform={overlay && position === "center" ? "translateY(-50%)" : undefined}
  aria-hidden={overlay ? "true" : undefined}
>
  {#if !overlay}
    <!-- Stand-in for a video frame in the style picker. -->
    <div class="absolute inset-0 opacity-25">
      <div class="absolute top-4 left-4 h-8 w-8 rounded-full bg-ink-3"></div>
      <div class="absolute top-6 right-6 h-3 w-12 rounded-[2px] bg-ink-3"></div>
      <div class="absolute bottom-10 left-1/2 h-14 w-20 -translate-x-1/2 rounded-[2px] bg-ink-3"></div>
    </div>
  {/if}
  <span
    class="relative z-10 inline-block max-w-[90%] text-center leading-tight"
    style:font-family={fontFamily}
    style:font-size={fontSize ?? preview.fontSize}
    style:font-weight={preview.fontWeight}
    style:color={preview.color}
    style:background={preview.background}
    style:text-shadow={preview.textShadow}
    style:padding={preview.padding}
    style:border-radius={preview.borderRadius}
    style:text-transform={preview.textTransform}
    style:letter-spacing={preview.letterSpacing}
  >
    {#if animation === "none"}
      {text}
    {:else if animation === "word"}
      {#key current}<span class="word-pop" style:animation-duration="{WORD_ANIMATION_MS}ms">{words[current]?.text ?? words.find((w) => w.at >= 0)?.text}</span>{/key}
    {:else}
      {#each words as word, i (i)}{#if word.at < 0}{word.text}{:else}<span class="word {animation}" class:on={clock >= word.at} style:transition-duration="{WORD_ANIMATION_MS}ms">{word.text}</span>{/if}{/each}
    {/if}
  </span>
</div>

<style>
  /* Mirrors assWordTags(): fade = alpha, pop = vertical scale from 30% (no horizontal scale, as in libass). */
  .word {
    display: inline-block;
    transition-property: opacity, transform;
    transition-timing-function: ease-out;
    transform-origin: 50% 80%;
  }
  .word:not(.on) {
    opacity: 0;
    transition-duration: 0s !important;
  }
  .pop:not(.on) {
    transform: scaleY(0.3);
  }
  /* Mirrors ASS_WORD_POP: 60% -> 112% -> 100%. */
  .word-pop {
    display: inline-block;
    animation-name: word-pop;
    animation-timing-function: ease-out;
  }
  @keyframes word-pop {
    0% { transform: scale(0.6); }
    60% { transform: scale(1.12); }
    100% { transform: scale(1); }
  }
</style>
