import { saveAdditionalInfo, saveGeneratedJsonOutput } from "$lib/ai/storage";
import type { GeneratedAiPayload } from "$lib/ai/generator";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import type { SavedPreset } from "$lib/mg30/presetLibrary";
import { upsertPreset } from "$lib/mg30/presetLibrary";
import { presetRepository } from "$lib/mg30/presetRepository.svelte";
import { presetLibrary } from "$lib/mg30/presetLibraryStore.svelte";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

export interface PersistedGeneratedPatch {
  formattedJson: string;
  savedPresets: SavedPreset[];
  /** Set when the library could not be written to its durable store. */
  warning?: string;
}

export type GeneratedPatchLoadResult = "loaded" | "saved-offline" | "failed";

export async function persistGeneratedPatch(
  name: string,
  generated: GeneratedAiPayload,
): Promise<PersistedGeneratedPatch> {
  const notes = generated.additionalInfo?.trim() || "No additionalInfo was provided by AI.";
  // The patch definition stays pure: notes live beside the preset, not inside
  // the JSON that is pasted or sent to the editor.
  const formattedJson = JSON.stringify(generated.config, null, 2);

  saveAdditionalInfo(notes);
  saveGeneratedJsonOutput(formattedJson);
  mg30Store.setActiveAdditionalInfo(notes);

  const report = await presetRepository.persist(
    upsertPreset(presetRepository.presets, name, generated.config, { additionalInfo: notes }),
  );

  // The generated patch is what the user is working on now, so the patch bar
  // must show it instead of whatever was selected before the AI loader.
  const saved = presetRepository.presets.find(
    (preset) => preset.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (saved) {
    presetLibrary.selectedPresetId = saved.id;
    presetLibrary.presetNameInput = saved.name;
  }

  // A freshly generated patch must win over an older editor draft.
  mg30Store.markExternalConfigUpdate();

  return {
    formattedJson,
    savedPresets: presetRepository.presets,
    warning: report.ok
      ? undefined
      : `Saved "${name}" for this session, but the library file could not be written (${report.message}). Use BACKUP in the patch list to export it.`,
  };
}

export async function loadGeneratedPatch(
  config: MG30FullConfig,
  name: string,
): Promise<GeneratedPatchLoadResult> {
  if (!mg30Store.isConnected) {
    mg30Store.appState = "ready";
    mg30Store.notify("info", `Saved "${name}". Connect the MG-30 to load it to the device.`);
    return "saved-offline";
  }

  const loaded = await mg30Store.loadPresetToDevice(config, name, {
    postResetDelayMs: 0,
    completionDelayMs: 1200,
    errorPrefix: MG30_MESSAGES.aiLoadError,
  });
  if (!loaded) {
    mg30Store.appState = "ready";
    return "failed";
  }
  return "loaded";
}

export async function revertPreviousAiConfig(
  previousConfigBackup: MG30FullConfig | null,
  basePresetLabel: string,
): Promise<{ ok: boolean; nextBaseConfigJson?: string }> {
  if (!previousConfigBackup) {
    return { ok: false };
  }

  const nextBaseConfigJson = JSON.stringify(previousConfigBackup, null, 2);
  saveGeneratedJsonOutput(nextBaseConfigJson);

  if (mg30Store.isConnected) {
    const loaded = await mg30Store.loadPresetToDevice(previousConfigBackup, basePresetLabel, {
      postResetDelayMs: 0,
      completionDelayMs: 0,
      errorPrefix: "Revert failed",
    });
    if (loaded) {
      mg30Store.notify("info", "Reverted to the previous patch");
    }
  } else {
    mg30Store.notify("info", "Reverted the editor to the previous patch");
  }

  return { ok: true, nextBaseConfigJson };
}
