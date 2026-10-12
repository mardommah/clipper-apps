<script lang="ts">
  import type { SessionUser } from "$shared/types";

  // "inline": open sidebar, Sign out always visible. "menu-up" / "menu-down": avatar popover
  // for the collapsed sidebar and the mobile header.
  let { user, variant = "menu-down" }: { user: SessionUser; variant?: "inline" | "menu-up" | "menu-down" } = $props();
  const initial = $derived((user.name || user.email).charAt(0).toUpperCase());
</script>

{#snippet avatar()}
  {#if user.picture}
    <img src={user.picture} alt="" referrerpolicy="no-referrer" class="h-8 w-8 shrink-0 rounded-full" />
  {:else}
    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold">{initial}</span>
  {/if}
{/snippet}

{#snippet signOut(cls: string)}
  <form method="POST" action="/api/auth/logout" class={cls}>
    <button class="btn btn-quiet w-full">Sign out</button>
  </form>
{/snippet}

{#if variant === "inline"}
  <div class="px-2">
    <div class="flex items-center gap-3">
      {@render avatar()}
      <div class="min-w-0">
        <p class="truncate text-sm font-semibold">{user.name}</p>
        <p class="truncate text-xs text-ink-3">{user.email}</p>
      </div>
    </div>
    {@render signOut("mt-3")}
  </div>
{:else}
  <details class="relative">
    <summary aria-label="Account: {user.email}" title={user.email} class="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
      {@render avatar()}
    </summary>
    <div class="card absolute z-40 w-60 p-3 {variant === 'menu-down' ? 'right-0 top-full mt-1' : 'left-0 bottom-full mb-1'}">
      <p class="truncate text-sm font-semibold">{user.name}</p>
      <p class="truncate text-xs text-ink-3">{user.email}</p>
      {@render signOut("mt-3")}
    </div>
  </details>
{/if}
