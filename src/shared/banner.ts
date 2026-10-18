/**
 * Shorts "banner" layout (news-clip style): the 720x1280 frame is a vertical gradient and the
 * video sits in a box of the chosen ratio, full width, centred. The headline goes on the band
 * above the box. Shared so the render (ffmpegArgs, overlayAss) and the editor preview agree.
 */
export const BANNER_RATIOS = { "16:9": [16, 9], "4:3": [4, 3], "1:1": [1, 1], "4:5": [4, 5] } as const;
export type BannerRatio = keyof typeof BANNER_RATIOS;

export interface Banner {
  ratio: BannerRatio;
  /** Gradient colours, #RRGGBB; the same twice = solid. */
  top: string;
  bottom: string;
}

export const DEFAULT_BANNER: Banner = { ratio: "4:3", top: "#0b3d91", bottom: "#05204d" };

/** Shorts output size; ASS PlayRes is 1080x1920 (1.5x). */
export const SHORTS_W = 720;
export const SHORTS_H = 1280;

/** Video box in output pixels, even sizes (libx264 yuv420p). */
export function bannerBox(ratio: BannerRatio): { w: number; h: number; y: number } {
  const [rw, rh] = BANNER_RATIOS[ratio];
  const h = Math.round((SHORTS_W * rh) / rw / 2) * 2;
  return { w: SHORTS_W, h, y: Math.round((SHORTS_H - h) / 4) * 2 };
}

/** Width / height of the crop taken from the source for the box (9:16 without a banner). */
export const cropRatio = (banner?: Banner | null) => {
  if (!banner) return 9 / 16;
  const [rw, rh] = BANNER_RATIOS[banner.ratio];
  return rw / rh;
};
