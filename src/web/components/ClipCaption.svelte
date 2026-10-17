<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../lib/api";
  import { setMeta, type ClipEntry } from "../lib/clips.svelte";
  import Spinner from "./Spinner.svelte";

  let { clip, aiEnabled }: { clip: ClipEntry; aiEnabled: boolean } = $props();

  // Local copies so typing (e.g. a trailing ", " in tags) isn't rewritten mid-edit; saved on every input.
  // Initial values only: ClipDetail re-creates this component per clip ({#key}).
  const initial = untrack(() => clip.meta);
  let title = $state(initial?.title ?? "");
  let description = $state(initial?.description ?? "");
  let tags = $state(initial?.tags.join(", ") ?? "");
  let generating = $state(false);
  let error = $state("");
  let copied = $state("");

  const hasText = $derived(Boolean(title || description || tags));

  function save() {
    setMeta(clip.id, {
      title: title.trim(),
      description: description.trim(),
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    });
  }

  // First suggestion comes from the server cache when there is one (0 tokens); "again" asks the AI.
  async function suggest(fresh: boolean) {
    generating = true;
    error = "";
    try {
      const meta = await api.clipMetadata(clip.id, fresh);
      title = meta.title;
      description = meta.description;
      tags = meta.tags.join(", ");
      save();
    } catch (err) {
      error = err instanceof Error ? err.message : "Could not write a suggestion";
    } finally {
      generating = false;
    }
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = label;
      setTimeout(() => copied === label && (copied = ""), 2000);
    } catch {
      error = "Clipboard unavailable. Select the text and copy it by hand.";
    }
  }

  // Caption as most apps want it: description, then tags as hashtags unless it already has some.
  const caption = $derived(
    [
      description.trim(),
      /#\w/.test(description)
        ? ""
        : tags.split(",").map((t) => t.trim().replace(/\s+/g, "")).filter(Boolean).map((t) => `#${t}`).join(" "),
    ]
      .filter(Boolean)
      .join("\n\n")
  );
</script>

<section class="card mt-4 p-4">
  <h2 class="panel-label mb-3">Title and description</h2>

  {#if aiEnabled}
    <button type="button" onclick={() => suggest(hasText)} disabled={generating} class="btn w-full {hasText ? 'btn-quiet' : 'btn-primary'}">
      {#if generating}<Spinner class="h-4 w-4" /> Reading the clip transcript{:else if hasText}Suggest again with AI{:else}Suggest with AI{/if}
    </button>
    <p class="mt-2 text-xs text-ink-3">Written from what is said in this clip and the source video title. Edit anything before posting.</p>
  {/if}

  <div class="mt-3 space-y-3">
    <label class="block">
      <span class="mb-1 flex items-center justify-between text-xs text-ink-2">
        Title
        <span class="flex items-center gap-3">
          <span class="font-mono text-ink-3">{title.length}/100</span>
          {#if title}<button type="button" onclick={() => copy("title", title)} class="underline underline-offset-2 hover:text-ink">{copied === "title" ? "Copied" : "Copy"}</button>{/if}
        </span>
      </span>
      <input bind:value={title} oninput={save} maxlength="100" class="field" placeholder="What happens in this clip" />
    </label>
    <label class="block">
      <span class="mb-1 flex items-center justify-between text-xs text-ink-2">
        Description
        {#if caption}<button type="button" onclick={() => copy("caption", caption)} class="underline underline-offset-2 hover:text-ink">{copied === "caption" ? "Copied" : "Copy with hashtags"}</button>{/if}
      </span>
      <textarea bind:value={description} oninput={save} maxlength="5000" rows="5" class="field resize-y"></textarea>
    </label>
    <label class="block">
      <span class="mb-1 block text-xs text-ink-2">Tags, comma separated</span>
      <input bind:value={tags} oninput={save} class="field" placeholder="podcast, interview" />
    </label>
  </div>

  {#if error}<p role="alert" class="mt-3 text-xs text-warn">{error}</p>{/if}
</section>
