import type { CustomSubtitleConfig } from "$shared/subtitle-styles";
import { api } from "./api";

/** Order-independent fingerprint of a style, to tell saved from edited. */
export const styleKey = (config: CustomSubtitleConfig) => JSON.stringify(config, Object.keys(config).sort());

/** Fingerprint of the style saved on the server for this account, null when none. */
export const savedStyle = $state<{ key: string | null }>({ key: null });

/** Load the saved style; null when the account has none or the server can't be reached. */
export async function loadSavedStyle(): Promise<CustomSubtitleConfig | null> {
  try {
    const { config } = await api.subtitleStyle();
    savedStyle.key = config ? styleKey(config) : null;
    return config;
  } catch {
    return null;
  }
}

export async function saveStyle(config: CustomSubtitleConfig): Promise<void> {
  const saved = await api.saveSubtitleStyle($state.snapshot(config));
  savedStyle.key = styleKey(saved.config);
}
