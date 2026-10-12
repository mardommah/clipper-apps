<script lang="ts">
  interface Props {
    videoId: string;
    startTime: number;
    endTime: number;
    onready?: (duration: number) => void;
    ontimeupdate?: (time: number) => void;
  }

  let { videoId, startTime, endTime, onready, ontimeupdate }: Props = $props();

  let playerError = $state("");

  // https://developers.google.com/youtube/iframe_api_reference#onError
  const ERRORS: Record<number, string> = {
    2: "Invalid video id.",
    5: "This video can't be played in the HTML5 player.",
    100: "Video not found or private.",
    101: "The owner doesn't allow this video to be embedded.",
    150: "The owner doesn't allow this video to be embedded.",
  };

  let container: HTMLDivElement;
  let player: any = null;
  let interval: ReturnType<typeof setInterval> | undefined;

  function loadApi(): Promise<void> {
    if (window.YT?.Player) return Promise.resolve();
    return new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = () => resolve();
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    });
  }

  function track() {
    clearInterval(interval);
    interval = setInterval(() => {
      if (!player?.getCurrentTime) return;
      const t = player.getCurrentTime();
      ontimeupdate?.(t);
      // Props are live getters, so this sees the latest endTime.
      if (endTime > 0 && t >= endTime) player.pauseVideo();
    }, 250);
  }

  // Recreate the player only when the video changes.
  $effect(() => {
    const id = videoId;
    let cancelled = false;

    loadApi().then(() => {
      if (cancelled) return;
      // YT replaces the target element with an iframe, so give it a fresh child.
      const target = document.createElement("div");
      target.className = "w-full h-full";
      container.replaceChildren(target);
      player = new window.YT.Player(target, {
        videoId: id,
        playerVars: { autoplay: 0, modestbranding: 1, rel: 0 },
        events: {
          onReady: (e: any) => {
            const d = e.target.getDuration();
            if (d > 0) onready?.(d);
          },
          onError: (e: any) => (playerError = ERRORS[e.data] ?? `Player error ${e.data}.`),
          onStateChange: (e: any) => {
            if (e.data === window.YT.PlayerState.PLAYING) track();
            else clearInterval(interval);
          },
        },
      });
    });

    return () => {
      cancelled = true;
      clearInterval(interval);
      player?.destroy();
      player = null;
    };
  });

  $effect(() => {
    if (startTime > 0) player?.seekTo?.(startTime, true);
  });
</script>

<div class="aspect-video w-full overflow-hidden rounded-[10px] bg-black">
  <div bind:this={container} class="w-full h-full"></div>
</div>
{#if playerError}
  <p class="mt-2 text-sm text-warn">
    {playerError} Preview unavailable, but you can still clip using the time inputs below.
  </p>
{/if}
