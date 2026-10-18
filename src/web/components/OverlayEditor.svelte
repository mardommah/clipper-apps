<script lang="ts">
  import { newTextLayer, sourceCredit, TEXT_FONTS, TEXT_LIMITS, TEXT_SLOTS, type TextLayer, type TextSlot } from "$shared/overlay";

  interface Props {
    texts: TextLayer[];
    /** Layer being edited; the preview highlights it and lets it be dragged. */
    selectedId: string;
    /** Channel handle or name of the open video, for "Use channel". */
    channel: string;
    /** Title of the picked chapter/moment, for "Use moment title". */
    momentTitle: string;
    /** Set once the user types a headline, so picking another moment no longer replaces it. */
    headlineEdited: boolean;
    isShorts: boolean;
  }

  let { texts = $bindable(), selectedId = $bindable(), channel, momentTitle, headlineEdited = $bindable(), isShorts }: Props = $props();

  const ROLE_LABEL: Record<TextLayer["role"], string> = { source: "Source credit", headline: "Headline", text: "Text" };
  const GRID: TextSlot[] = ["top-left", "top", "top-right", "middle-left", "middle", "middle-right", "bottom-left", "bottom", "bottom-right"];
  const COLORS = ["#FFFFFF", "#FFD700", "#00FF88", "#FF6B6B", "#00BFFF", "#000000"];

  function add() {
    const layer = newTextLayer("text");
    texts.push(layer);
    selectedId = layer.id;
  }

  function remove(id: string) {
    texts = texts.filter((t) => t.id !== id);
    if (selectedId === id) selectedId = texts[0]?.id ?? "";
  }

  const label = (t: TextLayer, i: number) => (t.role === "text" ? `Text ${texts.slice(0, i + 1).filter((x) => x.role === "text").length}` : ROLE_LABEL[t.role]);
  const pick = (on: boolean) => `pick min-h-10 px-3 py-2 ${on ? "pick-on" : ""}`;
</script>

{#snippet colour(value: string, set: (v: string) => void, name: string)}
  <div class="flex flex-wrap items-center gap-2">
    {#each COLORS as c (c)}
      <button onclick={() => set(c)} aria-label="{name} {c}" class="h-8 w-8 rounded-full border-2 {value.toUpperCase() === c ? 'border-accent' : 'border-line'}" style:background-color={c}></button>
    {/each}
    <input type="color" {value} oninput={(e) => set(e.currentTarget.value.toUpperCase())} aria-label="Custom {name}" class="h-8 w-10 cursor-pointer rounded border border-line bg-transparent" />
  </div>
{/snippet}

<div class="space-y-3">
  <p class="text-xs text-ink-3">Drag a text in the preview to put it anywhere, or pick a spot below. Wrap words in *stars* to highlight them.</p>

  {#each texts as layer, i (layer.id)}
    {@const open = selectedId === layer.id}
    <div class="card {open ? 'border-accent' : ''}">
      <div class="flex items-center gap-2 p-3">
        <button onclick={() => (selectedId = open ? "" : layer.id)} aria-expanded={open} class="min-w-0 flex-1 text-left">
          <span class="block text-xs text-ink-3">{label(layer, i)}{layer.slot === "custom" ? " · dragged" : ` · ${TEXT_SLOTS[layer.slot]}`}</span>
          <span class="block truncate text-sm {layer.text.trim() ? 'text-ink' : 'text-ink-3'}">{layer.text.trim() || "Empty, not shown"}</span>
        </button>
        <button onclick={() => remove(layer.id)} class="btn btn-quiet shrink-0 px-3 text-xs" aria-label="Remove {label(layer, i)}">Remove</button>
      </div>

      {#if open}
        <div class="space-y-4 border-t border-line p-3">
          <label class="block">
            <span class="sr-only">Text</span>
            <textarea
              bind:value={layer.text}
              oninput={() => { if (layer.role === "headline") headlineEdited = true; }}
              maxlength={TEXT_LIMITS.chars}
              rows="2"
              placeholder={layer.role === "source" ? "Source: YT/@channel" : layer.role === "headline" ? "Ferry Irwandi on *leaders* who *listen*" : "Your text"}
              class="field resize-none py-2.5 text-sm"
            ></textarea>
            <span class="mt-1 block text-right font-mono text-[11px] text-ink-3">{layer.text.length}/{TEXT_LIMITS.chars}</span>
          </label>
          {#if layer.role === "source" && channel && layer.text !== sourceCredit(channel)}
            <button onclick={() => (layer.text = sourceCredit(channel))} class="btn btn-quiet -mt-2 w-full text-xs">Use {sourceCredit(channel)}</button>
          {/if}
          {#if layer.role === "headline" && momentTitle && layer.text !== momentTitle}
            <button onclick={() => { layer.text = momentTitle; headlineEdited = false; }} class="btn btn-quiet -mt-2 w-full text-xs">Use moment title</button>
          {/if}

          <div>
            <span class="mb-2 block text-xs text-ink-3">Position</span>
            <div class="flex gap-3">
              <div class="grid w-[132px] shrink-0 grid-cols-3 gap-1" role="group" aria-label="Position on the frame">
                {#each GRID as slot (slot)}
                  <button onclick={() => (layer.slot = slot)} aria-label={TEXT_SLOTS[slot]} aria-pressed={layer.slot === slot} class="h-10 rounded border {layer.slot === slot ? 'border-accent bg-accent' : 'border-line bg-surface-2 hover:border-ink-3'}"></button>
                {/each}
              </div>
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                {#if isShorts}
                  {#each ["above-video", "below-video"] as const as slot (slot)}
                    <button onclick={() => (layer.slot = slot)} class="{pick(layer.slot === slot)} text-xs">{TEXT_SLOTS[slot]}</button>
                  {/each}
                {/if}
                {#if layer.slot === "custom"}<p class="text-[11px] text-ink-3">Dragged in the preview. Pick a spot to snap it back.</p>{/if}
              </div>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <label class="block text-xs text-ink-3">Font
              <select bind:value={layer.style.font} class="field mt-2 py-2 text-sm">
                {#each TEXT_FONTS as font (font)}<option value={font} style:font-family={font}>{font}</option>{/each}
              </select>
            </label>
            <label class="block text-xs text-ink-3">Size <span class="font-mono">{layer.style.size}</span>
              <input type="range" min={16} max={160} step={1} bind:value={layer.style.size} class="mt-2 h-9 w-full accent-accent" />
            </label>
          </div>

          <div class="flex gap-2">
            <button onclick={() => (layer.style.bold = !layer.style.bold)} aria-pressed={layer.style.bold} class="{pick(layer.style.bold)} flex-1 text-sm font-bold">Bold</button>
            <button onclick={() => (layer.style.uppercase = !layer.style.uppercase)} aria-pressed={layer.style.uppercase} class="{pick(layer.style.uppercase)} flex-1 text-sm">UPPER CASE</button>
          </div>

          <div><span class="mb-2 block text-xs text-ink-3">Text colour</span>{@render colour(layer.style.color, (v) => (layer.style.color = v), "text colour")}</div>
          <div><span class="mb-2 block text-xs text-ink-3">*Highlight* colour</span>{@render colour(layer.style.highlight, (v) => (layer.style.highlight = v), "highlight colour")}</div>

          <div>
            <span class="mb-2 block text-xs text-ink-3">Background box</span>
            <div class="flex flex-wrap items-center gap-2">
              <button onclick={() => (layer.style.box = "none")} class="{pick(layer.style.box === 'none')} text-xs">None</button>
              {@render colour(layer.style.box === "none" ? "" : layer.style.box, (v) => (layer.style.box = v), "box colour")}
            </div>
          </div>

          {#if layer.style.box === "none"}
            <div class="grid grid-cols-[1fr_auto] items-end gap-3">
              <label class="block text-xs text-ink-3">Outline <span class="font-mono">{layer.style.outline}</span>
                <input type="range" min={0} max={10} step={1} bind:value={layer.style.outline} class="mt-2 h-9 w-full accent-accent" />
              </label>
              <input type="color" value={layer.style.outlineColor} oninput={(e) => (layer.style.outlineColor = e.currentTarget.value.toUpperCase())} aria-label="Outline colour" class="mb-0.5 h-9 w-10 cursor-pointer rounded border border-line bg-transparent" />
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/each}

  {#if texts.length < TEXT_LIMITS.layers}
    <button onclick={add} class="btn btn-quiet w-full">Add text</button>
  {:else}
    <p class="text-xs text-warn">Up to {TEXT_LIMITS.layers} texts per clip. Remove one to add another.</p>
  {/if}
  <p class="text-xs text-ink-3">Empty texts are left out. Every text shows for the whole clip; thumbnail frames stay clean.</p>
</div>
