<script lang="ts">
  import { formatTime, parseTime } from "$shared/youtube";

  interface Props {
    startTime: number;
    endTime: number;
    duration: number;
    currentTime: number;
  }

  let { startTime = $bindable(), endTime = $bindable(), duration, currentTime }: Props = $props();

  const pct = (t: number) => (duration > 0 ? (t / duration) * 100 : 0);
  const clipLength = $derived(endTime - startTime);

  function setStart(t: number) {
    if (t >= 0 && t < endTime) startTime = t;
  }
  function setEnd(t: number) {
    if (t > startTime && t <= duration) endTime = t;
  }

  // Text inputs commit on change (blur/Enter) and snap back to the formatted value,
  // so typing "1:3" on the way to "1:30" doesn't jump the range around.
  function commit(e: Event, set: (t: number) => void, get: () => number) {
    const input = e.currentTarget as HTMLInputElement;
    set(parseTime(input.value));
    input.value = formatTime(get());
  }

  const fields = [
    { label: "Start", get: () => startTime, set: setStart },
    { label: "End", get: () => endTime, set: setEnd },
  ];
</script>

<div class="space-y-4">
  <div class="relative h-14 overflow-hidden rounded-lg bg-surface-2">
    <div
      class="absolute h-full border-x-[3px] border-accent bg-accent/15"
      style:left="{pct(startTime)}%"
      style:width="{pct(endTime) - pct(startTime)}%"
    ></div>
    <div class="absolute z-10 h-full w-px bg-ink" style:left="{pct(currentTime)}%"></div>
    <div class="absolute inset-0 flex items-center justify-between px-3 font-mono text-[11px] text-ink-3">
      <span>{formatTime(startTime)}</span>
      <span class="text-ink">{formatTime(currentTime)}</span>
      <span>{formatTime(endTime)}</span>
    </div>
  </div>

  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    {#each fields as field (field.label)}
      <div>
        <span class="mb-1 block text-xs text-ink-3">{field.label}</span>
        <div class="flex items-center gap-2">
          <input
            type="text"
            value={formatTime(field.get())}
            onchange={(e) => commit(e, field.set, field.get)}
            placeholder="0:00"
            aria-label="{field.label} time"
            class="field w-20 px-2 py-2 font-mono text-sm sm:w-24"
          />
          <input
            type="range"
            min={0}
            max={duration}
            step={1}
            value={field.get()}
            oninput={(e) => field.set(Number(e.currentTarget.value))}
            aria-label="{field.label} slider"
            class="h-8 flex-1 accent-accent"
          />
        </div>
      </div>
    {/each}
  </div>

  <p class="font-mono text-[11px] text-ink-3">
    Clip duration {formatTime(clipLength)}
    {#if clipLength > 600}
      <span class="text-warn">· over the 10 minute limit, the server will reject it</span>
    {/if}
  </p>
</div>
