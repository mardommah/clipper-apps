<script lang="ts">
  let { unreachable = false }: { unreachable?: boolean } = $props();

  // Set by /api/auth/callback when sign-in did not complete.
  const MESSAGES: Record<string, string> = {
    denied: "This Google account is not on the access list. Ask the owner to add it, or sign in with another account.",
    cancelled: "Sign-in was cancelled. Choose an account to continue.",
    failed: "Sign-in could not be verified. Try again.",
  };
  const reason = new URLSearchParams(location.search).get("auth");
  const message = $derived(
    unreachable
      ? "The server did not respond. Check your connection, then reload the page."
      : (reason && MESSAGES[reason]) || ""
  );
  if (reason) history.replaceState(null, "", location.pathname);
</script>

<main class="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-10">
  <div class="timeline-motif mb-6" aria-hidden="true"></div>
  <p class="flex items-center gap-2 text-lg font-semibold"><span class="h-5 w-[3px] bg-accent"></span>Clipper</p>
  <h1 class="mt-6 text-2xl font-semibold">Sign in to continue</h1>
  <p class="mt-2 text-sm leading-relaxed text-ink-2">Access is limited to approved Google accounts.</p>
  {#if message}<p role="alert" class="mt-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{message}</p>{/if}
  <a href="/api/auth/login" class="btn btn-primary mt-6 w-full gap-3">
    <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.35 11.1H12v2.9h5.35c-.25 1.45-1.6 4.25-5.35 4.25-3.22 0-5.85-2.67-5.85-5.95S8.78 6.35 12 6.35c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.8 14.55 2.85 12 2.85 6.95 2.85 2.85 6.95 2.85 12S6.95 21.15 12 21.15c6.92 0 9.5-4.86 9.5-7.35 0-.5-.05-.88-.15-1.25z" /></svg>
    Sign in with Google
  </a>
</main>
