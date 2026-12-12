import {
  DEFAULT_MG30_CONFIG,
  DEFAULT_PRESET_NAME,
} from "$lib/mg30/constants/defaults";
import {
  type SavedPreset,
  deletePresetFromLibrary,
  exportPresetAsJsonFile,
  loadSavedPresets,
  parseImportedPresetFile,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";
import { mg30Store } from "$lib/mg30/mg30State.svelte";

type SetBaseline = (json: string) => void;

export class JsonPresetController {
  savedPresets = $state<SavedPreset[]>([]);
  selectedPresetId = $state("");
  presetNameInput = $state(mg30Store.activePresetName || DEFAULT_PRESET_NAME);

  mount() {
    this.savedPresets = loadSavedPresets();
  }

  private getSelectedPreset(): { config: MG30FullConfig; name: string } | null {
    if (!this.selectedPresetId) {
      return { config: DEFAULT_MG30_CONFIG, name: DEFAULT_PRESET_NAME };
    }
    const preset = this.savedPresets.find(
      (item) => item.id === this.selectedPresetId,
    );
    return preset ? { config: preset.config, name: preset.name } : null;
  }

  selectPreset(presetId: string) {
    this.selectedPresetId = presetId;
  }

  private prepareSelectedPreset(setBaseline: SetBaseline) {
    const preset = this.getSelectedPreset();
    if (!preset) return null;
    this.presetNameInput = preset.name;
    setBaseline(JSON.stringify(preset.config, null, 4));
    mg30Store.setActivePreset(preset.config, preset.name);
    return preset;
  }

  previewSelectedPreset(setBaseline: SetBaseline) {
    const preset = this.prepareSelectedPreset(setBaseline);
    if (!preset) return;
    mg30Store.liveCCEnabled = false;
    mg30Store.status = `Previewing "${preset.name}". Load to device to enable LIVE CC.`;
  }

  async loadSelectedPreset(setBaseline: SetBaseline) {
    const preset = this.prepareSelectedPreset(setBaseline);
    if (!preset) return;
    if (!mg30Store.isConnected) {
      mg30Store.liveCCEnabled = false;
      mg30Store.status = `Previewing "${preset.name}". Connect MG-30 to load it.`;
      return;
    }
    await mg30Store.loadPresetToDevice(preset.config, preset.name, {
      completionDelayMs: 1500,
    });
  }

  saveCurrentPreset(
    config: MG30FullConfig | null,
    hasWarning: boolean,
    setBaseline: SetBaseline,
  ) {
    if (hasWarning || !config) {
      mg30Store.status = "⛔ Fix JSON errors before saving preset";
      return;
    }

    const rawName = this.presetNameInput.trim();
    const trimmedName = rawName || DEFAULT_PRESET_NAME;

    // Saving under another preset's name silently replaces it in the library;
    // refuse instead, unless the user is explicitly updating the selected one.
    const clash = rawName
      ? this.savedPresets.find(
          (preset) =>
            preset.id !== this.selectedPresetId &&
            preset.name.toLowerCase() === rawName.toLowerCase(),
        )
      : undefined;
    if (clash) {
      mg30Store.status = `⚠ A preset called "${clash.name}" already exists. Select it to overwrite, or use another name.`;
      return;
    }

    this.presetNameInput = trimmedName;
    this.savedPresets = savePresetToLibrary(trimmedName, config);

    setBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(config, trimmedName);
    mg30Store.status = `✅ Saved "${trimmedName}"`;
  }

  deletePreset(presetId: string) {
    if (!presetId) return;
    this.savedPresets = deletePresetFromLibrary(presetId);
    if (this.selectedPresetId === presetId) this.selectedPresetId = "";
    mg30Store.status = "🗑 Deleted preset from library";
  }

  deleteSelectedPreset() {
    this.deletePreset(this.selectedPresetId);
  }

  async exportJson(config: MG30FullConfig | null, hasWarning: boolean) {
    if (hasWarning || !config) return;
    try {
      const savedPath = await exportPresetAsJsonFile(
        this.presetNameInput,
        config,
      );
      mg30Store.status = `✅ Exported to ${savedPath}`;
    } catch (err) {
      mg30Store.status = `❌ Export failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async importFile(file: File, setBaseline: SetBaseline) {
    try {
      const { name, config } = await parseImportedPresetFile(file);
      this.presetNameInput = name;
      this.savedPresets = savePresetToLibrary(name, config);
      const imported = this.savedPresets.find(
        (preset) => preset.name.toLowerCase() === name.trim().toLowerCase(),
      );
      if (imported) this.selectedPresetId = imported.id;
      setBaseline(JSON.stringify(config, null, 4));
      mg30Store.liveCCEnabled = false;
      mg30Store.setActivePreset(config, name);
      mg30Store.status = `✅ Imported "${name}" for preview`;
    } catch (err) {
      mg30Store.status = `❌ ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
