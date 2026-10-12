<script lang="ts">
  import { TRENDING_CATEGORIES, type TrendingCategory, type TrendingVideo } from "$shared/types";
  import { formatTime } from "$shared/youtube";
  import { api } from "../lib/api";
  import Spinner from "./Spinner.svelte";

  let { onpick }: { onpick: (videoId: string) => void } = $props();

  let category = $state<TrendingCategory>("podcast");
  let videos = $state<TrendingVideo[]>([]);
  let region = $state("");
  let loading = $state(true);
  let error = $state("");

  const categories = Object.entries(TRENDING_CATEGORIES) as [TrendingCategory, { label: string }][];
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  function age(iso: string): string {
    const hours = (Date.now() - new Date(iso).getTime()) / 3_600_000;
    if (hours < 24) return relative.format(-Math.max(1, Math.round(hours)), "hour");
    return relative.format(-Math.round(hours / 24), "day");
  }

  $effect(() => {
    const current = category;
    loading = true;
    error = "";
    api
      .trending(current)
      .then((res) => {
        if (current !== category) return;
        videos = res.videos;
        region = res.region;
      })
      .catch((err) => {
        if (current === category) error = (err as Error).message;
      })
      .finally(() => {
        if (current === category) loading = false;
      });
  });
</script>

<section class="mt-2">
  <div class="mb-3 flex items-baseline justify-between gap-3">
    <h2 class="panel-label">Trending now{region ? ` · ${region}` : ""}</h2>
    <span class="text-[11px] text-ink-3">Pick one to start clipping</span>
  </div>

  <div class="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
    {#each categories as [key, c] (key)}
      <button
        onclick={() => (category = key)}
        class="pick shrink-0 px-3 py-2 text-sm whitespace-nowrap"
        class:pick-on={category === key}
      >
        {c.label}
      </button>
    {/each}
  </div>

  {#if loading && videos.length === 0}
    <div class="py-10 text-center text-ink-3">
      <Spinner class="mx-auto mb-2 h-6 w-6 text-accent" />
      <p class="text-sm">Loading trending videos...</p>
    </div>
  {:else if error}
    <p class="py-6 text-sm text-warn">{error}</p>
  {:else if videos.length === 0}
    <p class="py-6 text-sm text-ink-3">No trending videos in this category right now.</p>
  {:else}
    <ul class="grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3" class:opacity-50={loading}>
      {#each videos as v (v.id)}
        <li>
          <button onclick={() => onpick(v.id)} class="group w-full text-left">
            <div class="relative aspect-video overflow-hidden rounded-[10px] border border-line bg-surface-2">
              {#if v.thumbnail}
                <img src={v.thumbnail} alt="" loading="lazy" class="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />
              {/if}
              <span class="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-white">
                {v.duration > 0 ? formatTime(v.duration) : "LIVE"}
              </span>
            </div>
            <p class="mt-2 line-clamp-2 text-sm font-medium text-ink group-hover:text-accent">{v.title}</p>
            <p class="mt-0.5 truncate text-xs text-ink-3">
              {v.channel} · {compact.format(v.views)} views · {age(v.publishedAt)}
            </p>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
