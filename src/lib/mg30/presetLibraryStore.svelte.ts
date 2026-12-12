import {
  type SavedPreset,
  deletePresetFromLibrary,
  exportPresetAsJsonFile,
  loadSavedPresets,
  parseImportedPresetFile,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";
import { DEFAULT_MG30_CONFIG, DEFAULT_PRESET_NAME } from "$lib/mg30/constants/defaults";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

export interface PresetSelection {
  id: string;
  name: string;
  config: MG30FullConfig;
}

export type SavePresetResult =
  { ok: true; name: string } | { ok: false; reason: "name-taken"; existingName: string };

/**
 * Single owner of preset-library state: what is saved, what is selected, and
 * what the name field holds. Every page reads and writes this one instance, so
 * navigating no longer drops the selection and no controller has to nest a
 * second controller to reach it.
 *
 * It owns data and persistence only — messaging and device/editor side effects
 * stay in the controllers that call it.
 */
export class PresetLibraryStore {
  savedPresets = $state<SavedPreset[]>([]);
  selectedPresetId = $state("");
  presetNameInput = $state(DEFAULT_PRESET_NAME);

  /** The selected patch, or the built-in default when nothing is selected. */
  get selection(): PresetSelection | null {
    if (!this.selectedPresetId) {
      return {
        id: "",
        name: DEFAULT_PRESET_NAME,
        config: DEFAULT_MG30_CONFIG,
      };
    }
    const preset = this.findById(this.selectedPresetId);
    return preset ? { id: preset.id, name: preset.name, config: preset.config } : null;
  }

  mount() {
    this.savedPresets = loadSavedPresets();
  }

  reset() {
    this.savedPresets = [];
    this.selectedPresetId = "";
    this.presetNameInput = DEFAULT_PRESET_NAME;
  }

  selectPreset(id: string) {
    this.selectedPresetId = id;
  }

  findById(id: string): SavedPreset | undefined {
    return this.savedPresets.find((preset) => preset.id === id);
  }

  findByName(name: string): SavedPreset | undefined {
    const needle = name.trim().toLowerCase();
    if (!needle) return undefined;
    return this.savedPresets.find((preset) => preset.name.toLowerCase() === needle);
  }

  /**
   * Saves under the current name field. Overwriting another preset's name is
   * refused so a stray rename cannot silently replace a saved patch; updating
   * the preset that is currently selected is allowed.
   */
  savePreset(config: MG30FullConfig): SavePresetResult {
    const rawName = this.presetNameInput.trim();
    const name = rawName || DEFAULT_PRESET_NAME;

    const clash = rawName ? this.findByName(rawName) : undefined;
    if (clash && clash.id !== this.selectedPresetId) {
      return { ok: false, reason: "name-taken", existingName: clash.name };
    }

    this.presetNameInput = name;
    this.savedPresets = savePresetToLibrary(name, config);
    return { ok: true, name };
  }

  deletePreset(id: string) {
    if (!id) return;
    this.savedPresets = deletePresetFromLibrary(id);
    if (this.selectedPresetId === id) {
      this.selectedPresetId = "";
    }
  }

  /** Parses an imported file. Throws when the file is not a valid preset. */
  readImportFile(file: File): Promise<{ name: string; config: MG30FullConfig }> {
    return parseImportedPresetFile(file);
  }

  /** Stores a freshly imported preset and selects it for preview. */
  adoptImportedPreset(name: string, config: MG30FullConfig): SavedPreset | undefined {
    this.presetNameInput = name;
    this.savedPresets = savePresetToLibrary(name, config);
    const imported = this.findByName(name);
    if (imported) this.selectedPresetId = imported.id;
    return imported;
  }

  exportPreset(config: MG30FullConfig): Promise<string> {
    return exportPresetAsJsonFile(this.presetNameInput, config);
  }
}

export const presetLibrary = new PresetLibraryStore();
