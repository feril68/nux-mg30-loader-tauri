import { loadGeneratedJsonOutput } from "$lib/ai/storage";
import {
  type SavedPreset,
  loadSavedPresets,
} from "$lib/mg30/presetLibrary";
import { mg30Store } from "$lib/mg30/mg30State.svelte";

export interface BaseConfigSelection {
  savedPresets: SavedPreset[];
  selectedBasePresetId: string;
  baseConfigJson: string;
  basePresetLabel: string;
}

export function resolveInitialBaseConfig(
  currentJson: string,
  force = false,
): BaseConfigSelection {
  const savedPresets = loadSavedPresets();

  if (!force && currentJson.trim()) {
    return {
      savedPresets,
      selectedBasePresetId: "__last__",
      baseConfigJson: currentJson,
      basePresetLabel: "Last Generated Patch",
    };
  }

  if (mg30Store.activeConfig) {
    return {
      savedPresets,
      selectedBasePresetId: "__last__",
      baseConfigJson: JSON.stringify(mg30Store.activeConfig, null, 2),
      basePresetLabel: mg30Store.activePresetName || "Active Editor Patch",
    };
  }

  const lastRaw = loadGeneratedJsonOutput().trim();
  if (lastRaw) {
    return {
      savedPresets,
      selectedBasePresetId: "__last__",
      baseConfigJson: lastRaw,
      basePresetLabel: "Last Generated Patch",
    };
  }

  if (savedPresets.length > 0) {
    return {
      savedPresets,
      selectedBasePresetId: savedPresets[0].id,
      baseConfigJson: JSON.stringify(savedPresets[0].config, null, 2),
      basePresetLabel: savedPresets[0].name,
    };
  }

  return {
    savedPresets,
    selectedBasePresetId: "__last__",
    baseConfigJson: currentJson,
    basePresetLabel: "Last Generated Patch",
  };
}

export function resolveBasePresetById(
  selectedBasePresetId: string,
  savedPresets: SavedPreset[],
  currentJson: string,
  currentLabel: string,
): { baseConfigJson: string; basePresetLabel: string } {
  if (selectedBasePresetId === "__last__") {
    const lastRaw = loadGeneratedJsonOutput().trim();
    if (lastRaw) {
      return {
        baseConfigJson: lastRaw,
        basePresetLabel: "Last Generated Patch",
      };
    }
    if (mg30Store.activeConfig) {
      return {
        baseConfigJson: JSON.stringify(mg30Store.activeConfig, null, 2),
        basePresetLabel: mg30Store.activePresetName || "Active Editor Patch",
      };
    }
    return { baseConfigJson: currentJson, basePresetLabel: currentLabel };
  }

  const found = savedPresets.find(
    (preset) => preset.id === selectedBasePresetId,
  );
  if (!found) {
    return { baseConfigJson: currentJson, basePresetLabel: currentLabel };
  }

  return {
    baseConfigJson: JSON.stringify(found.config, null, 2),
    basePresetLabel: found.name,
  };
}
