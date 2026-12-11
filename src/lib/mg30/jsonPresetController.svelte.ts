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

  async selectPreset(presetId: string, setBaseline: SetBaseline) {
    let config: MG30FullConfig;
    let name: string;
    if (!presetId) {
      config = DEFAULT_MG30_CONFIG;
      name = DEFAULT_PRESET_NAME;
    } else {
      const found = this.savedPresets.find((preset) => preset.id === presetId);
      if (!found) return;
      config = found.config;
      name = found.name;
    }

    this.presetNameInput = name;
    setBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(config, name);
    if (mg30Store.isConnected) {
      await mg30Store.loadPresetToDevice(config, name, {
        completionDelayMs: 1500,
      });
    } else {
      mg30Store.status = `Loaded "${name}" into editor. Connect MG-30 to load to device.`;
    }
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

    const trimmedName = this.presetNameInput.trim() || DEFAULT_PRESET_NAME;
    this.presetNameInput = trimmedName;
    this.savedPresets = savePresetToLibrary(trimmedName, config);
    const saved = this.savedPresets.find(
      (preset) => preset.name.toLowerCase() === trimmedName.toLowerCase(),
    );
    if (saved) this.selectedPresetId = saved.id;

    setBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(config, trimmedName);
    mg30Store.status = `✅ Saved "${trimmedName}"`;
  }

  deleteSelectedPreset() {
    if (!this.selectedPresetId) return;
    this.savedPresets = deletePresetFromLibrary(this.selectedPresetId);
    this.selectedPresetId = "";
    mg30Store.status = "🗑 Deleted preset from library";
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
      mg30Store.setActivePreset(config, name);
      mg30Store.status = `✅ Imported "${name}"`;
    } catch (err) {
      mg30Store.status = `❌ ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
