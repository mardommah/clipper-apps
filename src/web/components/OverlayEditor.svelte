<script lang="ts">
  import { OVERLAY_LIMITS, sourceCredit, type ClipOverlay } from "$shared/overlay";

  interface Props {
    overlay: ClipOverlay;
    /** Channel handle or name of the open video, for "Use channel". */
    channel: string;
    /** Title of the picked chapter/moment, for "Use moment title". */
    momentTitle: string;
    /** Set once the user types a headline, so picking another moment no longer replaces it. */
    headlineEdited: boolean;
  }

  let { overlay = $bindable(), channel, momentTitle, headlineEdited = $bindable() }: Props = $props();
</script>

<div class="space-y-5">
  <label class="block">
    <span class="mb-2 block text-xs text-ink-3">Source credit, top right</span>
    <input bind:value={overlay.source} maxlength={OVERLAY_LIMITS.source} placeholder="Source: YT/@channel" class="field py-2.5 text-sm" />
  </label>
  {#if channel && overlay.source !== sourceCredit(channel)}
    <button onclick={() => (overlay.source = sourceCredit(channel))} class="btn btn-quiet -mt-3 w-full text-xs">Use {sourceCredit(channel)}</button>
  {/if}

  <label class="block">
    <span class="mb-2 block text-xs text-ink-3">Headline, what the clip is about</span>
    <textarea
      bind:value={overlay.headline}
      oninput={() => (headlineEdited = true)}
      maxlength={OVERLAY_LIMITS.headline}
      rows="3"
      placeholder="Ferry Irwandi on *leaders* who *listen*"
      class="field resize-none py-2.5 text-sm"
    ></textarea>
    <span class="mt-1 flex justify-between gap-3 text-[11px] text-ink-3">
      <span>Wrap words in *stars* to highlight them yellow.</span>
      <span class="font-mono">{overlay.headline.length}/{OVERLAY_LIMITS.headline}</span>
    </span>
  </label>
  {#if momentTitle && overlay.headline !== momentTitle}
    <button onclick={() => { overlay.headline = momentTitle; headlineEdited = false; }} class="btn btn-quiet -mt-3 w-full text-xs">Use moment title</button>
  {/if}
  <p class="text-xs text-ink-3">Leave a field empty to leave it out. Both show for the whole clip; thumbnail frames stay clean.</p>
</div>
