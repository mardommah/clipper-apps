<script lang="ts">
  import { formatTime } from "$shared/youtube";
  import type { ViralMoment, ViralTag } from "$shared/transcript-analyzer";
  import { langLabel } from "../lib/lang";
  import Spinner from "./Spinner.svelte";

  interface Props {
    moments: ViralMoment[];
    loading: boolean;
    error: string;
    availableLanguages: string[];
    downloadedSubtitles: string[];
    hasHeatmap: boolean;
    aiEnabled: boolean;
    loadingText?: string;
    aiMeta?: { model: string; createdAt: number; cached: boolean };
    onanalyze: (lang: string | null) => void;
    onanalyzeai: (lang: string, fresh?: boolean) => void;
    onselect: (start: number, end: number, title: string) => void;
  }

  let {
    moments,
    loading,
    loadingText = "Reading the transcript...",
    error,
    availableLanguages,
    downloadedSubtitles,
    hasHeatmap,
    aiEnabled,
    aiMeta,
    onanalyze,
    onanalyzeai,
    onselect,
  }: Props = $props();

  const TAG_LABELS: Record<ViralTag, string> = {
    hook: "Hook",
    emotional: "Energy",
    question: "Q&A",
    "key-point": "Key point",
    story: "Story",
    punchy: "Punchy",
    controversial: "Hot take",
    funny: "Funny",
    replayed: "Most replayed",
    ai: "AI pick",
  };

  function ago(ts: number): string {
    const min = Math.round((Date.now() - ts) / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  }

  // Downloaded (instantly analyzable) languages first.
  const langOptions = $derived(
    [...downloadedSubtitles, ...availableLanguages.filter((l) => !downloadedSubtitles.includes(l))].slice(0, 10)
  );
  // Initial default only (parent remounts this per video); the user picks afterwards.
  // svelte-ignore state_referenced_locally
  let lang = $state<string | null>(downloadedSubtitles[0] ?? null);
</script>

<div class="space-y-3">
  {#if loading}
    <div class="py-4 text-center text-ink-3">
      <Spinner class="mx-auto mb-2 h-6 w-6 text-accent" />
      <p class="text-sm">{loadingText}</p>
    </div>
  {:else if moments.length === 0}
    {#if downloadedSubtitles.length === 0 && !hasHeatmap}
      <p class="py-2 text-sm leading-relaxed text-ink-2">
        This video has no captions to read and no replay data, so there is nothing to score. Use Chapters, or drag the
        range handles yourself.
      </p>
    {:else}
      <div class="flex flex-wrap gap-2">
        {#if downloadedSubtitles.length > 0}
          <select bind:value={lang} class="field min-w-0 flex-1 px-3 py-2 text-sm">
            {#each langOptions as l (l)}
              <option value={l}>{langLabel(l)}{downloadedSubtitles.includes(l) ? " ✓" : ""}</option>
            {/each}
          </select>
        {/if}
        <button onclick={() => onanalyze(lang)} class="btn btn-quiet px-4 text-sm whitespace-nowrap">Scan</button>
        {#if aiEnabled && lang}
          <button
            onclick={() => lang && onanalyzeai(lang)}
            title="Let the model pick clips from the transcript"
            class="btn btn-quiet px-4 text-sm whitespace-nowrap"
          >
            Ask AI
          </button>
        {/if}
      </div>
      <p class="text-[11px] leading-relaxed text-ink-3">
        {#if hasHeatmap && downloadedSubtitles.length > 0}
          Combines the YouTube "most replayed" curve with transcript scoring.
        {:else if hasHeatmap}
          Uses the YouTube "most replayed" curve. This video has no transcript.
        {:else}
          Scores the transcript on hooks, questions, story beats and energy.
        {/if}
      </p>
    {/if}
    {#if error}
      <p class="text-sm text-warn">{error}</p>
    {/if}
  {:else}
    <div class="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
      {#each moments as moment, i (i)}
        <button onclick={() => onselect(moment.startTime, moment.endTime, moment.title)} class="pick w-full p-3 text-left">
          <div class="flex items-baseline justify-between gap-3">
            <span class="font-mono text-xs text-accent">{formatTime(moment.startTime)}</span>
            <span class="font-mono text-[11px] text-ink-3">{moment.score}</span>
          </div>
          <p class="mt-1 text-sm leading-snug font-medium text-ink">{moment.title}</p>
          <p class="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-2">{moment.preview}</p>
          <div class="mt-2 flex items-center justify-between gap-2">
            <span class="truncate text-[11px] text-ink-3">
              {moment.tags.slice(0, 3).map((t) => TAG_LABELS[t]).join(" · ")}
            </span>
            <span class="font-mono text-[11px] whitespace-nowrap text-ink-3">
              {formatTime(moment.endTime - moment.startTime)}
            </span>
          </div>
        </button>
      {/each}

      {#if aiMeta}
        <p class="pt-1 text-[11px] text-ink-3">
          {aiMeta.cached ? "From cache, no tokens used" : "Fresh analysis"} · {aiMeta.model} · {ago(aiMeta.createdAt)}
        </p>
      {/if}

      <div class="flex gap-2 pt-1">
        <button onclick={() => onanalyze(lang)} class="flex-1 py-2 text-xs text-ink-3 hover:text-ink">
          {aiMeta ? "Use heuristics" : "Scan again"}
        </button>
        {#if aiEnabled && lang}
          <button
            onclick={() => lang && onanalyzeai(lang, aiMeta ? true : false)}
            title={aiMeta ? "Ignore the cached result and run the model again (uses tokens)" : undefined}
            class="flex-1 py-2 text-xs text-ink-3 hover:text-ink"
          >
            {aiMeta ? "Re-run AI, fresh" : "Ask AI"}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>
