<script lang="ts">
  import type { ClipEntry } from "../lib/clips.svelte";

  // Drawn in the browser from the finished clip: no server encode on the i3, and the file is
  // same-origin so the canvas stays exportable.
  let { clip }: { clip: ClipEntry } = $props();

  const COLORS = [
    { label: "White", value: "#ffffff" },
    { label: "Yellow", value: "#ffd400" },
    { label: "Red", value: "#ff3b2f" },
  ];
  const STRIP = 6;

  let video = $state<HTMLVideoElement>();
  let canvas = $state<HTMLCanvasElement>();
  let duration = $state(0);
  let time = $state(0);
  let frames = $state<{ t: number; src: string }[]>([]);
  /** null = follow the clip's title (it may arrive later from "Suggest with AI"). */
  let typed = $state<string | null>(null);
  const text = $derived(typed ?? clip.meta?.title ?? "");
  let position = $state<"top" | "bottom">("bottom");
  let color = $state(COLORS[1].value);
  let shade = $state(true);
  let frameReady = $state(false);
  let error = $state("");

  const src = $derived(`/clips/${clip.outputPath}`);

  function seek(el: HTMLVideoElement, t: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = () => { el.removeEventListener("error", fail); resolve(); };
      const fail = () => { el.removeEventListener("seeked", done); reject(new Error("Could not read the clip")); };
      el.addEventListener("seeked", done, { once: true });
      el.addEventListener("error", fail, { once: true });
      el.currentTime = t;
    });
  }

  /** Greedy word wrap, then shrink until the title fits in 3 lines. */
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

  async function draw() {
    if (!video || !canvas || !frameReady) return;
    const vertical = video.videoHeight > video.videoWidth;
    // YouTube's recommended 1280x720; vertical clips are 720x1280 already.
    const [W, H] = vertical ? [720, 1280] : [1280, 720];
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    const scale = Math.max(W / video.videoWidth, H / video.videoHeight);
    const w = video.videoWidth * scale;
    const h = video.videoHeight * scale;
    ctx.drawImage(video, (W - w) / 2, (H - h) / 2, w, h);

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

  async function pick(t: number) {
    if (!video) return;
    time = t;
    try {
      await seek(video, t);
      frameReady = true;
      draw();
    } catch (err) {
      error = (err as Error).message;
    }
  }

  /** Small previews spread across the clip, read from a second element so the main frame stays put. */
  async function buildStrip(d: number) {
    const scout = document.createElement("video");
    scout.muted = true;
    scout.preload = "auto";
    scout.src = src;
    const small = document.createElement("canvas");
    const out: { t: number; src: string }[] = [];
    try {
      await new Promise((resolve, reject) => { scout.onloadeddata = resolve; scout.onerror = reject; });
      for (let i = 0; i < STRIP; i++) {
        const t = (d * (i + 0.5)) / STRIP;
        await seek(scout, t);
        small.width = 160;
        small.height = Math.round((160 * scout.videoHeight) / scout.videoWidth);
        small.getContext("2d")!.drawImage(scout, 0, 0, small.width, small.height);
        out.push({ t, src: small.toDataURL("image/jpeg", 0.7) });
        frames = [...out];
      }
    } catch {
      /* The strip is a shortcut; the slider still works. */
    } finally {
      scout.removeAttribute("src");
      scout.load();
    }
  }

  function onMetadata() {
    if (!video) return;
    duration = video.duration;
    pick(Math.min(duration / 3, Math.max(0, duration - 0.1)));
    buildStrip(duration);
  }

  $effect(() => {
    // Redraw on any option change.
    void [text, position, color, shade];
    draw();
  });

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

<section class="card mt-4 space-y-4 p-4">
  <h2 class="panel-label">Thumbnail</h2>
  <video bind:this={video} {src} muted playsinline preload="auto" onloadedmetadata={onMetadata} class="hidden"></video>

  <canvas bind:this={canvas} class="mx-auto block max-h-[50dvh] w-auto max-w-full rounded-[10px] bg-black" aria-label="Thumbnail preview"></canvas>
  {#if error}<p class="text-xs text-warn">{error}. The clip may have been deleted; create it again.</p>{/if}

  {#if frames.length > 0}
    <div class="grid grid-cols-6 gap-1.5">
      {#each frames as frame (frame.t)}
        <button onclick={() => pick(frame.t)} class="pick overflow-hidden p-0" class:pick-on={Math.abs(frame.t - time) < 0.05} aria-label="Use frame at {frame.t.toFixed(1)} seconds">
          <img src={frame.src} alt="" class="block w-full" />
        </button>
      {/each}
    </div>
  {/if}
  <label class="block text-xs text-ink-3">
    Frame <span class="font-mono">{time.toFixed(1)} s</span>
    <input type="range" min={0} max={Math.max(0, duration - 0.05)} step={0.1} value={time} onchange={(e) => pick(Number(e.currentTarget.value))} disabled={!duration} class="mt-2 w-full accent-accent" />
  </label>
  <p class="text-xs text-ink-3">Subtitles are burned into the clip. Pick a frame between lines for a clean picture.</p>

  <label class="block text-xs text-ink-3">
    Text
    <input value={text} oninput={(e) => (typed = e.currentTarget.value)} maxlength={80} placeholder="Leave empty for a plain frame" class="field mt-2 text-sm" />
  </label>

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

  <button onclick={download} disabled={!frameReady} class="btn btn-quiet w-full">Save thumbnail (JPG)</button>
</section>
