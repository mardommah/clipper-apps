<script lang="ts">
  // Step indicator for the editor and the clip page. Steps are clickable: going back (or ahead)
  // never loses anything, every step only edits state the parent owns.
  let { steps, current = $bindable() }: { steps: { id: string; label: string }[]; current: number } = $props();
</script>

<nav aria-label="Steps" class="mb-4">
  <ol class="flex gap-1.5">
    {#each steps as step, i (step.id)}
      <li class="min-w-0 flex-1">
        <button
          onclick={() => (current = i)}
          aria-current={i === current ? "step" : undefined}
          class="w-full rounded-lg px-1 py-2 text-left"
        >
          <span class="mb-1.5 block h-1 rounded-full {i <= current ? 'bg-accent' : 'bg-surface-2'}"></span>
          <span class="block truncate text-[11px] {i === current ? 'font-semibold text-ink' : 'text-ink-3'}"><span class="font-mono">{i + 1}</span> {step.label}</span>
        </button>
      </li>
    {/each}
  </ol>
</nav>
