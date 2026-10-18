<script lang="ts">
  import { formatTime } from "$shared/youtube";
  import type { Chapter } from "$shared/types";

  let { chapters, onselect }: { chapters: Chapter[]; onselect: (start: number, end: number, title: string) => void } = $props();
</script>

{#if chapters.length === 0}
  <p class="py-3 text-sm leading-relaxed text-ink-2">
    This video has no chapters. Open <strong class="font-medium text-ink">Viral moments</strong> to search the
    transcript and replay data instead, or drag the range handles yourself.
  </p>
{:else}
  <div class="max-h-80 space-y-2 overflow-y-auto pr-1">
    {#each chapters as chapter, i (i)}
      <button onclick={() => onselect(chapter.startTime, chapter.endTime, chapter.title)} class="pick w-full p-3 text-left">
        <p class="truncate text-sm font-medium text-ink">{chapter.title}</p>
        <p class="mt-1 font-mono text-[11px] text-ink-3">
          {formatTime(chapter.startTime)} - {formatTime(chapter.endTime)} · {formatTime(
            chapter.endTime - chapter.startTime
          )}
        </p>
      </button>
    {/each}
  </div>
{/if}
