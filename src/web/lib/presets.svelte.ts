import type { ClipPreset } from "$shared/types";
import { api } from "./api";

/** This account's saved clip presets (server side, so they follow the user across devices). */
export const presets = $state<{ list: ClipPreset[]; loaded: boolean }>({ list: [], loaded: false });

export async function loadPresets(): Promise<void> {
  try {
    presets.list = (await api.presets()).presets;
  } catch {
    // Editor works without presets; the list just stays empty.
  } finally {
    presets.loaded = true;
  }
}

export async function savePreset(preset: ClipPreset): Promise<void> {
  presets.list = (await api.savePreset($state.snapshot(preset))).presets;
}

export async function deletePreset(name: string): Promise<void> {
  presets.list = (await api.deletePreset(name)).presets;
}
