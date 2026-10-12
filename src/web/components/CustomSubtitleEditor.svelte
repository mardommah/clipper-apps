<script lang="ts">
  import { type CustomSubtitleConfig, customConfigToPreview, customSubtitleFontSize } from "$shared/subtitle-styles";
  import type { ClipFormat } from "$shared/types";
  import { savedStyle, saveStyle, styleKey } from "../lib/subtitle-style.svelte";
  import SubtitlePreview from "./SubtitlePreview.svelte";

  let { config = $bindable(), format }: { config: CustomSubtitleConfig; format: ClipFormat } = $props();
  const sizePx = $derived(customSubtitleFontSize(config, format === "shorts"));

  let saving = $state(false);
  let saveError = $state("");
  const isSaved = $derived(savedStyle.key === styleKey(config));

  async function save() {
    saving = true;
    saveError = "";
    try {
      await saveStyle(config);
    } catch (err) {
      saveError = `Style not saved: ${err instanceof Error ? err.message : "server unreachable"}. Try again.`;
    } finally {
      saving = false;
    }
  }

  function setCustomSize(value: number) {
    if (Number.isFinite(value)) config.fontSize = Math.max(12, Math.min(80, Math.round(value)));
  }

  const FONTS = ["Arial", "Impact", "Helvetica", "Verdana", "Georgia", "Courier New", "Times New Roman"];
  const TEXT_COLORS = ["#ffffff", "#FFD700", "#00ff88", "#FF6B6B", "#00BFFF", "#FF69B4", "#FFA500"];
  const BG_COLORS = ["#000000", "#1a1a2e", "#16213e", "#0f3460"];

  const toggle = (active: boolean) =>
    active ? "bg-accent text-accent-ink font-medium" : "bg-surface-2 text-ink-2 hover:text-ink";
  const swatch = (active: boolean) => (active ? "border-accent scale-110" : "border-line hover:border-ink-3");
</script>

{#snippet choice<T extends string | boolean | number>(value: T, current: T, label: string, set: (v: T) => void, extra = "")}
  <button onclick={() => set(value)} class="flex-1 py-2 rounded-lg text-sm transition-all {toggle(current === value)} {extra}">
    {label}
  </button>
{/snippet}

<div class="mt-4 space-y-5 border-t border-line pt-5">
  <div>
    <span class="block text-xs text-ink-3 mb-2">Preview</span>
    <SubtitlePreview
      preview={customConfigToPreview(config)}
      fontFamily={config.fontFamily}
      text="Your custom subtitle"
      class="rounded-xl h-28 pb-4"
    />
  </div>

  <label class="block text-xs text-ink-3">
    Font
    <select
      bind:value={config.fontFamily}
      class="field mt-2 py-2.5 text-sm"
    >
      {#each FONTS as font (font)}
        <option value={font} style:font-family={font}>{font}</option>
      {/each}
    </select>
  </label>

  <div class="grid grid-cols-2 gap-3">
    <div>
      <span class="block text-xs text-ink-3 mb-2">Size</span>
      <div class="flex gap-2">
        {#each ["small", "medium", "large"] as const as size (size)}
          {@render choice(size, config.fontSize, size[0].toUpperCase() + size.slice(1), (v) => (config.fontSize = v))}
        {/each}
      </div>
      <label class="mt-3 block text-xs text-ink-3">Custom size (px)
        <span class="mt-1 flex items-center gap-2">
          <input type="range" min={12} max={80} step={1} value={sizePx} oninput={(e) => setCustomSize(Number(e.currentTarget.value))} class="min-w-0 flex-1 accent-accent" />
          <input type="number" min={12} max={80} step={1} value={sizePx} onchange={(e) => { setCustomSize(e.currentTarget.valueAsNumber); e.currentTarget.value = String(sizePx); }} aria-label="Custom subtitle font size in pixels" class="field w-17 px-2 py-2 text-center font-mono text-sm" />
        </span>
      </label>
    </div>
    <div>
      <span class="block text-xs text-ink-3 mb-2">Weight</span>
      <div class="flex gap-2">
        {@render choice(false, config.bold, "Normal", (v) => (config.bold = v))}
        {@render choice(true, config.bold, "Bold", (v) => (config.bold = v), "font-bold")}
      </div>
    </div>
  </div>

  <div>
    <span class="block text-xs text-ink-3 mb-2">Text Color</span>
    <div class="flex items-center gap-2 flex-wrap">
      {#each TEXT_COLORS as color (color)}
        <button
          onclick={() => (config.fontColor = color)}
          aria-label="Text color {color}"
          class="w-9 h-9 rounded-full border-2 transition-all {swatch(config.fontColor === color)}"
          style:background-color={color}
        ></button>
      {/each}
      <label
        class="relative w-9 h-9 rounded-full cursor-pointer overflow-hidden border-2 border-line hover:border-ink-3 bg-surface-2"
      >
        <input type="color" bind:value={config.fontColor} aria-label="Custom text color" class="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
    </div>
  </div>

  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <label class="block text-xs text-ink-3">
      Outline Color
      <span class="mt-2 flex items-center gap-3">
        <input
          type="color"
          bind:value={config.outlineColor}
          class="h-10 w-10 cursor-pointer rounded-lg border border-line bg-transparent"
        />
        <span class="font-mono">{config.outlineColor}</span>
      </span>
    </label>
    <label class="block text-xs text-ink-3">
      Outline Size: {config.outlineSize}
      <input type="range" min={0} max={5} step={1} bind:value={config.outlineSize} class="mt-2 h-8 w-full accent-accent" />
    </label>
  </div>

  <div>
    <span class="block text-xs text-ink-3 mb-2">Background</span>
    <div class="flex items-center gap-3 flex-wrap">
      <button
        onclick={() => (config.backgroundColor = "none")}
        class="px-4 py-2 rounded-lg text-sm transition-all {toggle(config.backgroundColor === 'none')}"
      >
        None
      </button>
      {#each BG_COLORS as color (color)}
        <button
          onclick={() => (config.backgroundColor = color)}
          aria-label="Background {color}"
          class="w-9 h-9 rounded-lg border-2 transition-all {swatch(config.backgroundColor === color)}"
          style:background-color={color}
        ></button>
      {/each}
      <label
        class="relative w-9 h-9 rounded-lg cursor-pointer overflow-hidden border-2 border-line hover:border-ink-3 flex items-center justify-center bg-surface-2"
      >
        <svg class="h-4 w-4 text-ink-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"
          />
        </svg>
        <input
          type="color"
          value={config.backgroundColor === "none" ? "#000000" : config.backgroundColor}
          oninput={(e) => (config.backgroundColor = e.currentTarget.value)}
          aria-label="Custom background color"
          class="absolute inset-0 opacity-0 cursor-pointer"
        />
      </label>
    </div>
  </div>

  <div class="grid grid-cols-2 gap-3">
    <div>
      <span class="block text-xs text-ink-3 mb-2">Position</span>
      <div class="flex gap-2">
        {@render choice("bottom", config.position, "Bottom", (v) => (config.position = v))}
        {@render choice("center", config.position, "Center", (v) => (config.position = v))}
      </div>
    </div>
    <div>
      <span class="block text-xs text-ink-3 mb-2">Case</span>
      <div class="flex gap-2">
        {@render choice("none", config.textTransform, "Normal", (v) => (config.textTransform = v))}
        {@render choice("uppercase", config.textTransform, "Upper", (v) => (config.textTransform = v), "uppercase")}
      </div>
    </div>
  </div>

  <div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
    <button onclick={save} disabled={saving || isSaved} class="btn btn-quiet disabled:opacity-50">
      {saving ? "Saving..." : isSaved ? "Saved" : "Save style"}
    </button>
    <span class="text-xs {saveError ? 'text-warn' : 'text-ink-3'}" aria-live="polite">
      {saveError || (isSaved ? "Saved to your account. It loads on every device you sign in on." : savedStyle.key ? "Unsaved changes." : "Not saved yet. Save it to reuse it next time.")}
    </span>
  </div>
</div>
