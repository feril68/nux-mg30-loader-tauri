import {
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import type { GeneratedAiPayload } from "$lib/ai/generator";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import {
  type SavedPreset,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

export interface PersistedGeneratedPatch {
  formattedJson: string;
  savedPresets: SavedPreset[];
}

export type GeneratedPatchLoadResult = "loaded" | "saved-offline" | "failed";

export function persistGeneratedPatch(
  name: string,
  generated: GeneratedAiPayload,
): PersistedGeneratedPatch {
  const notes =
    generated.additionalInfo?.trim() ||
    "No additionalInfo was provided by AI.";
  const formattedJson = JSON.stringify(
    { ...generated.config, additionalInfo: notes },
    null,
    2,
  );

  saveAdditionalInfo(notes);
  saveGeneratedJsonOutput(formattedJson);
  const savedPresets = savePresetToLibrary(name, generated.config, notes);
  // A freshly generated patch must win over an older editor draft.
  mg30Store.markExternalConfigUpdate();

  return { formattedJson, savedPresets };
}

export async function loadGeneratedPatch(
  config: MG30FullConfig,
  name: string,
): Promise<GeneratedPatchLoadResult> {
  if (!mg30Store.isConnected) {
    mg30Store.appState = "ready";
    mg30Store.status = `Saved "${name}". Connect MG-30 to load to device.`;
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
    const loaded = await mg30Store.loadPresetToDevice(
      previousConfigBackup,
      basePresetLabel,
      {
        postResetDelayMs: 0,
        completionDelayMs: 0,
        errorPrefix: "❌ Revert failed",
      },
    );
    if (loaded) {
      mg30Store.status = "↩ Reverted to previous patch";
    }
  } else {
    mg30Store.status = "↩ Reverted editor to previous patch";
  }

  return { ok: true, nextBaseConfigJson };
}
