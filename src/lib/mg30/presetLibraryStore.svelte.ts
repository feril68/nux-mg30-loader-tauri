import { presetRepository } from "$lib/mg30/presetRepository.svelte";
import {
  type LibraryMergeResult,
  type PresetMeta,
  type SavedPreset,
  MAX_LIBRARY_PRESETS,
  exportLibraryAsJsonFile,
  exportPresetAsJsonFile,
  composePresetName,
  findPresetByName,
  parsePresetName,
  mergeLibraries,
  normalisePresetName,
  parseImportedPresetFile,
  parseLibraryBackupFile,
  removePresetById,
  upsertPreset,
} from "$lib/mg30/presetLibrary";
import type { PresetWriteReport } from "$lib/mg30/presetRepository.svelte";
import { DEFAULT_MG30_CONFIG, DEFAULT_PRESET_NAME } from "$lib/mg30/constants/defaults";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

export interface PresetSelection {
  id: string;
  name: string;
  config: MG30FullConfig;
  /** Markdown notes stored beside the preset. */
  additionalInfo?: string;
}

export type SavePresetResult =
  | { ok: true; name: string; warning?: string }
  | { ok: false; reason: "name-taken"; existingName: string }
  | { ok: false; reason: "library-full"; limit: number };

/**
 * Owns preset *selection* and the library actions; the library itself lives in
 * `presetRepository` so every page reads the same durable list.
 *
 * Nothing here reports to the user: results are returned and the controllers
 * decide how to phrase them.
 */
export class PresetLibraryStore {
  selectedPresetId = $state("");
  presetNameInput = $state(DEFAULT_PRESET_NAME);

  get savedPresets(): SavedPreset[] {
    return presetRepository.presets;
  }

  get storageKind() {
    return presetRepository.storageKind;
  }

  /** Set when the durable copy could not be used at load time. */
  get loadWarning(): string | null {
    return presetRepository.loadWarning;
  }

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
    return preset
      ? {
          id: preset.id,
          name: preset.name,
          config: preset.config,
          additionalInfo: preset.additionalInfo,
        }
      : null;
  }

  async mount(): Promise<void> {
    await presetRepository.ensureLoaded();
  }

  reset() {
    this.selectedPresetId = "";
    this.presetNameInput = DEFAULT_PRESET_NAME;
    presetRepository.reset();
  }

  selectPreset(id: string) {
    this.selectedPresetId = id;
  }

  findById(id: string): SavedPreset | undefined {
    return this.savedPresets.find((preset) => preset.id === id);
  }

  findByName(name: string): SavedPreset | undefined {
    return findPresetByName(this.savedPresets, name);
  }

  /**
   * Saves under the current name field. Overwriting another preset's name is
   * refused so a stray rename cannot silently replace a saved patch; updating
   * the preset that is currently selected is allowed.
   */
  async savePreset(config: MG30FullConfig, notes?: string): Promise<SavePresetResult> {
    const rawName = this.presetNameInput.trim();
    const name = normalisePresetName(rawName);

    const selected = this.selectedPresetId ? this.findById(this.selectedPresetId) : undefined;
    const clash = rawName ? this.findByName(rawName) : undefined;

    // The name belongs to a different preset: refuse rather than overwrite it.
    if (clash && clash.id !== this.selectedPresetId) {
      return { ok: false, reason: "name-taken", existingName: clash.name };
    }

    // Selected presets are revised (a rename keeps the entry); otherwise a new
    // preset is created, and the room left in the library only matters then.
    if (!selected && !clash && this.savedPresets.length >= MAX_LIBRARY_PRESETS) {
      return { ok: false, reason: "library-full", limit: MAX_LIBRARY_PRESETS };
    }

    this.presetNameInput = name;
    const report = await presetRepository.persist(
      upsertPreset(this.savedPresets, name, config, {
        targetId: selected?.id,
        additionalInfo: notes,
        meta: parsePresetName(name),
      }),
    );

    // Follow the save: the patch bar must show the preset that was just written,
    // whether it was created or renamed.
    const saved = this.findByName(name);
    if (saved) {
      this.selectedPresetId = saved.id;
    }

    return report.ok ? { ok: true, name } : { ok: true, name, warning: report.message };
  }

  /** Renames a preset from structured fields, keeping its id and selection. */
  async renamePreset(
    id: string,
    meta: PresetMeta,
  ): Promise<
    { ok: true; name: string } | { ok: false; reason: "name-taken"; existingName: string }
  > {
    const preset = this.findById(id);
    if (!preset) return { ok: false, reason: "name-taken", existingName: "" };

    const name = composePresetName(meta);
    const clash = this.findByName(name);
    if (clash && clash.id !== id) {
      return { ok: false, reason: "name-taken", existingName: clash.name };
    }

    await presetRepository.persist(
      upsertPreset(this.savedPresets, name, preset.config, {
        additionalInfo: preset.additionalInfo,
        targetId: id,
        meta,
      }),
    );

    if (this.selectedPresetId === id) {
      this.presetNameInput = name;
    }
    return { ok: true, name };
  }

  /** Clears the selection so the next SAVE creates a preset instead of revising one. */
  startNewPreset() {
    this.selectedPresetId = "";
    this.presetNameInput = "";
  }

  async deletePreset(id: string): Promise<PresetWriteReport> {
    if (!id) return { ok: true };
    const report = await presetRepository.persist(removePresetById(this.savedPresets, id));
    if (this.selectedPresetId === id) {
      this.selectedPresetId = "";
    }
    return report;
  }

  /** Parses an imported file. Throws when the file is not a valid preset. */
  readImportFile(file: File): Promise<{ name: string; config: MG30FullConfig }> {
    return parseImportedPresetFile(file);
  }

  /** Stores a freshly imported preset and selects it for preview. */
  async adoptImportedPreset(
    name: string,
    config: MG30FullConfig,
  ): Promise<{ preset: SavedPreset | undefined; report: PresetWriteReport }> {
    this.presetNameInput = name;
    const report = await presetRepository.persist(upsertPreset(this.savedPresets, name, config));
    const preset = this.findByName(name);
    if (preset) this.selectedPresetId = preset.id;
    return { preset, report };
  }

  exportPreset(config: MG30FullConfig): Promise<string> {
    return exportPresetAsJsonFile(this.presetNameInput, config);
  }

  /** Writes the whole library to a backup file and returns its path. */
  async backupLibrary(): Promise<{ path: string; count: number }> {
    const presets = this.savedPresets;
    const path = await exportLibraryAsJsonFile(presets);
    return { path, count: presets.length };
  }

  /** Merges a backup file into the library, keeping the newer copy of a patch. */
  async restoreLibrary(file: File): Promise<LibraryMergeResult & { report: PresetWriteReport }> {
    const incoming = await parseLibraryBackupFile(file);
    const merged = mergeLibraries(this.savedPresets, incoming);
    const report = await presetRepository.persist(merged.presets);
    return { ...merged, report };
  }
}

export const presetLibrary = new PresetLibraryStore();
