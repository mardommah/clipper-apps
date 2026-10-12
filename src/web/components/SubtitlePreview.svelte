<script lang="ts">
  import type { SubtitleStyleConfig } from "$shared/subtitle-styles";

  interface Props {
    preview: SubtitleStyleConfig["preview"];
    fontFamily?: string;
    text: string;
    class?: string;
    overlay?: boolean;
    position?: "bottom" | "center";
    fontSize?: string;
    bottomPercent?: number;
  }

  let { preview, fontFamily, text, class: className = "h-24 pb-3", overlay = false, position = "bottom", fontSize, bottomPercent = 4 }: Props = $props();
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
    {text}
  </span>
</div>
