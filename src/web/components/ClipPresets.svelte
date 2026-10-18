<script lang="ts">
  import type { ClipPreset } from "$shared/types";
  import { deletePreset, presets, savePreset } from "../lib/presets.svelte";

  interface Props {
    /** Current editor settings, without a name. */
    current: Omit<ClipPreset, "name">;
    onapply: (preset: ClipPreset) => void;
    /** "apply" = pick a saved preset only; "save" = save the current settings too. */
    mode: "apply" | "save";
  }

  let { current, onapply, mode }: Props = $props();

  let name = $state("");
  let busy = $state(false);
  let error = $state("");
  let message = $state("");

  async function act(fn: () => Promise<void>, done: string) {
    busy = true;
    error = message = "";
    try {
      await fn();
      message = done;
    } catch (err) {
      error = err instanceof Error ? err.message : "Server unreachable";
    } finally {
      busy = false;
    }
  }

  const save = () => act(() => savePreset({ ...current, name: name.trim() }), `Saved as "${name.trim()}".`);
</script>

<div class="space-y-3">
  {#if presets.list.length}
    <ul class="space-y-1.5">
      {#each presets.list as preset (preset.name)}
        <li class="flex items-center gap-2">
          <button onclick={() => { onapply(preset); message = `Applied "${preset.name}".`; error = ""; }} class="pick min-w-0 flex-1 px-3 py-2 text-left">
            <span class="block truncate text-sm font-medium text-ink">{preset.name}</span>
            <span class="block truncate text-[11px] text-ink-3">
              {preset.format === "shorts" ? `Shorts${preset.banner ? `, banner ${preset.banner.ratio}` : ""}` : "Landscape"} · {preset.speed}x · {preset.subtitles ? preset.subtitleStyle : "no subtitles"}
            </span>
          </button>
          {#if mode === "save"}
            <button onclick={() => act(() => deletePreset(preset.name), `Deleted "${preset.name}".`)} disabled={busy} class="btn btn-quiet shrink-0 text-xs" aria-label="Delete preset {preset.name}">Delete</button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if mode === "apply"}
    <p class="text-xs text-ink-3">No presets yet. Set up a clip, then save it as a preset on the Create step.</p>
  {/if}

  {#if mode === "save"}
    <form onsubmit={(e) => { e.preventDefault(); save(); }} class="flex gap-2">
      <input bind:value={name} maxlength={40} placeholder="Preset name" aria-label="Preset name" class="field min-w-0 flex-1 py-2 text-sm" />
      <button disabled={busy || !name.trim()} class="btn btn-quiet shrink-0 text-sm">Save</button>
    </form>
    <p class="text-[11px] text-ink-3">Saves format, framing, banner, speed, subtitle style and the text layout (positions, styles, extra texts). Range, source credit and headline stay per video. Same name replaces the preset.</p>
  {/if}
  {#if error}<p class="text-xs text-warn">{error}</p>{:else if message}<p class="text-xs text-ink-2" aria-live="polite">{message}</p>{/if}
</div>
