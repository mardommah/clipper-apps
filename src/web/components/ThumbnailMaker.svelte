<script lang="ts">
  import { api } from "../lib/api";
  import type { ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";

  // Drawn in the browser on frames the server saved WITHOUT subtitles while encoding the clip
  // (same-origin, so the canvas stays exportable). No extra encode on the i3.
  let { clip, aiEnabled = false }: { clip: ClipEntry; aiEnabled?: boolean } = $props();

  const COLORS = [
    { label: "White", value: "#ffffff" },
    { label: "Yellow", value: "#ffd400" },
    { label: "Red", value: "#ff3b2f" },
  ];
  const STRIP = 6;

  let canvas = $state<HTMLCanvasElement>();
  let frames = $state<{ t: number; url: string }[]>([]);
  let loading = $state(true);
  let index = $state(0);
  let image = $state<HTMLImageElement | null>(null);
  /** null = follow the clip's title (it may arrive later from "Suggest with AI"). */
  let typed = $state<string | null>(null);
  const text = $derived(typed ?? clip.meta?.title ?? "");
  let position = $state<"top" | "bottom">("bottom");
  let color = $state(COLORS[1].value);
  let shade = $state(true);
  let error = $state("");

  let ideas = $state<string[]>([]);
  let suggesting = $state(false);
  let ideaNote = $state("");

  const strip = $derived(
    frames.length <= STRIP ? frames.map((_, i) => i) : Array.from({ length: STRIP }, (_, i) => Math.round(((i + 0.5) * frames.length) / STRIP - 0.5))
  );

  $effect(() => {
    api.clipFrames(clip.id).then(
      (r) => {
        frames = r.frames;
        loading = false;
        if (frames.length > 0) pick(Math.floor(frames.length / 3));
      },
      (err) => {
        loading = false;
        error = err instanceof Error ? err.message : "Could not load frames";
      }
    );
  });

  function pick(i: number) {
    index = i;
    const img = new Image();
    img.onload = () => {
      if (index === i) image = img;
    };
    img.onerror = () => (error = "Could not load this frame. The clip may have expired.");
    img.src = frames[i].url;
  }

  /** Greedy word wrap, then shrink until the text fits in 3 lines. */
  function layout(ctx: CanvasRenderingContext2D, words: string[], maxWidth: number, start: number, min: number) {
    for (let size = start; ; size = Math.max(min, Math.floor(size * 0.92))) {
      ctx.font = `700 ${size}px "IBM Plex Sans", Impact, sans-serif`;
      const lines: string[] = [];
      for (const word of words) {
        const last = lines.at(-1);
        if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
        else lines.push(word);
      }
      const fits = lines.length <= 3 && lines.every((l) => ctx.measureText(l).width <= maxWidth);
      if (fits || size === min) return { size, lines };
    }
  }

  async function draw(img: HTMLImageElement) {
    if (!canvas) return;
    // Frames are already 1280x720 (landscape) or 720x1280 (Shorts).
    const [W, H] = [img.naturalWidth, img.naturalHeight];
    const vertical = H > W;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, W, H);

    const words = text.trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return;
    await document.fonts.load(`700 40px "IBM Plex Sans"`).catch(() => {});
    const { size, lines } = layout(ctx, words, W * 0.9, Math.round(H * (vertical ? 0.075 : 0.14)), Math.round(H * 0.035));
    const lineHeight = size * 1.08;
    const block = lineHeight * lines.length;
    const margin = H * (vertical ? 0.12 : 0.07);
    const top = position === "top" ? margin : H - margin - block;

    if (shade) {
      const g = position === "top" ? ctx.createLinearGradient(0, 0, 0, top + block + H * 0.15) : ctx.createLinearGradient(0, H, 0, top - H * 0.15);
      g.addColorStop(0, "rgba(0,0,0,0.75)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = "#000000";
    ctx.fillStyle = color;
    lines.forEach((line, i) => {
      const y = top + i * lineHeight;
      ctx.strokeText(line, W / 2, y);
      ctx.fillText(line, W / 2, y);
    });
  }

  $effect(() => {
    void [text, position, color, shade];
    if (image) draw(image);
  });

  // First request reads the server cache (0 tokens when already suggested); "again" asks the AI.
  async function suggest(fresh: boolean) {
    suggesting = true;
    ideaNote = "";
    try {
      const r = await api.thumbnailText(clip.id, fresh);
      ideas = r.texts;
    } catch (err) {
      ideaNote = err instanceof Error ? err.message : "Could not write a suggestion";
    } finally {
      suggesting = false;
    }
  }

  function download() {
    canvas?.toBlob(
      (blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = clip.filename.replace(/\.mp4$/i, "") + "-thumbnail.jpg";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      },
      "image/jpeg",
      0.9
    );
  }
</script>

<section class="card space-y-4 p-4">
  <h2 class="panel-label">Thumbnail</h2>

  {#if loading}
    <p class="flex items-center gap-2 text-xs text-ink-3"><Spinner class="h-4 w-4" /> Loading frames</p>
  {:else if frames.length === 0}
    <p class="text-xs text-warn">{error || "This clip has no saved frames (made before thumbnails were added). Create the clip again to make a thumbnail."}</p>
  {:else}
    <canvas bind:this={canvas} class="mx-auto block max-h-[50dvh] w-auto max-w-full rounded-[10px] bg-black" aria-label="Thumbnail preview"></canvas>
    {#if error}<p class="text-xs text-warn">{error}</p>{/if}

    <div class="grid grid-cols-6 gap-1.5">
      {#each strip as i (i)}
        <button onclick={() => pick(i)} class="pick overflow-hidden p-0" class:pick-on={i === index} aria-label="Use frame at {frames[i].t} seconds">
          <img src={frames[i].url} alt="" loading="lazy" class="block w-full" />
        </button>
      {/each}
    </div>
    <label class="block text-xs text-ink-3">
      Frame <span class="font-mono">{frames[index].t} s</span>
      <input type="range" min={0} max={frames.length - 1} step={1} value={index} oninput={(e) => pick(Number(e.currentTarget.value))} class="mt-2 w-full accent-accent" />
    </label>
    <p class="text-xs text-ink-3">Frames are saved without subtitles, so any moment works.</p>

    <label class="block text-xs text-ink-3">
      Text
      <input value={text} oninput={(e) => (typed = e.currentTarget.value)} maxlength={80} placeholder="Leave empty for a plain frame" class="field mt-2 text-sm" />
    </label>

    {#if aiEnabled}
      <div class="space-y-2">
        <button type="button" onclick={() => suggest(ideas.length > 0)} disabled={suggesting} class="btn btn-quiet w-full">
          {#if suggesting}<Spinner class="h-4 w-4" /> Reading the clip transcript{:else if ideas.length > 0}Suggest again with AI{:else}Suggest text with AI{/if}
        </button>
        {#if ideas.length > 0}
          <div class="flex flex-wrap gap-2">
            {#each ideas as idea (idea)}
              <button onclick={() => (typed = idea)} class="pick px-3 py-2 text-xs" class:pick-on={text === idea}>{idea}</button>
            {/each}
          </div>
        {/if}
        {#if ideaNote}<p class="text-xs text-warn">{ideaNote}</p>{/if}
      </div>
    {/if}

    <div class="grid grid-cols-2 gap-3">
      <div>
        <span class="mb-2 block text-xs text-ink-3">Position</span>
        <div class="flex gap-2">
          {#each ["top", "bottom"] as const as p (p)}
            <button onclick={() => (position = p)} aria-pressed={position === p} class="pick flex-1 py-2 text-xs" class:pick-on={position === p}>{p === "top" ? "Top" : "Bottom"}</button>
          {/each}
        </div>
      </div>
      <div>
        <span class="mb-2 block text-xs text-ink-3">Color</span>
        <div class="flex items-center gap-2">
          {#each COLORS as c (c.value)}
            <button onclick={() => (color = c.value)} aria-label="{c.label} text" aria-pressed={color === c.value} class="h-9 w-9 rounded-full border-2 {color === c.value ? 'border-accent' : 'border-line'}" style:background-color={c.value}></button>
          {/each}
          <label class="ml-auto flex items-center gap-2 text-xs text-ink-2"><input type="checkbox" bind:checked={shade} class="accent-accent" /> Shade</label>
        </div>
      </div>
    </div>

    <button onclick={download} disabled={!image} class="btn btn-quiet w-full">Save thumbnail (JPG)</button>
  {/if}
</section>
