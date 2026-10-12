/// <reference types="vite/client" />

// YouTube IFrame API, loaded at runtime from youtube.com/iframe_api.
interface Window {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  YT: any;
  onYouTubeIframeAPIReady: () => void;
}
