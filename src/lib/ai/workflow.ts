import { useOllama } from "$lib/ai/generator";
import {
  type AISettings,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import {
  type SavedPreset,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";
export {
  resolveBasePresetById,
  resolveInitialBaseConfig,
  type BaseConfigSelection,
} from "$lib/ai/baseConfigSelection";
export { copyAiWebChatPrompt } from "$lib/ai/webChatPrompt";

export type LoaderMode = "create" | "refine";

export interface CreateToneInput {
  songName: string;
  artistName: string;
  instrumentName: string;
  additionalInfo: string;
}
export interface RefinePatchInput {
  parsedBaseConfig: MG30FullConfig | null;
  refinementPrompt: string;
  basePresetLabel: string;
}

export interface RunAiWorkflowParams {
  mode: LoaderMode;
  settings: AISettings;
  createInput: CreateToneInput;
  refineInput: RefinePatchInput;
}

export interface RunAiWorkflowResult {
  ok: boolean;
  savedPresets?: SavedPreset[];
  previousConfigBackup?: MG30FullConfig | null;
  nextBaseConfigJson?: string;
  nextBasePresetLabel?: string;
  resetCreateForm?: boolean;
  resetRefinePrompt?: boolean;
}

function getOllamaActions() {
  return useOllama();
}

function buildAutoTitle(
  mode: LoaderMode,
  createInput: CreateToneInput,
  refineInput: RefinePatchInput,
): string {
  if (mode === "refine") {
    return `${refineInput.basePresetLabel} (Refined)`;
  }
  const artistPrefix = createInput.artistName.trim()
    ? `${createInput.artistName.trim()} - `
    : "";
  return `${artistPrefix}${createInput.songName.trim()} (${createInput.instrumentName.trim()})`;
}

export function appendQuickTweak(
  existingPrompt: string,
  tweak: string,
): string {
  const trimmed = existingPrompt.trim();
  return trimmed ? `${trimmed}; ${tweak.toLowerCase()}` : tweak;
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

export function validateAiWorkflowInput(
  params: RunAiWorkflowParams,
): string | null {
  const { mode, settings, createInput, refineInput } = params;

  if (settings.provider === "gemini" && !settings.geminiApiKey.trim()) {
    return "❌ Gemini API key is required";
  }

  if (
    mode === "create" &&
    (!createInput.songName.trim() || !createInput.instrumentName.trim())
  ) {
    return MG30_MESSAGES.aiValidationError;
  }

  if (mode === "refine") {
    if (!refineInput.parsedBaseConfig) {
      return "⛔ Select or paste a valid MG-30 JSON config to refine";
    }
    if (!refineInput.refinementPrompt.trim()) {
      return "⛔ Describe how you want to refine the tone";
    }
  }

  return null;
}

export async function runAiGenerateAndLoadWorkflow(
  params: RunAiWorkflowParams,
): Promise<RunAiWorkflowResult> {
  const { mode, settings, createInput, refineInput } = params;

  if (mg30Store.appState === "loading") {
    return { ok: false };
  }

  const validationError = validateAiWorkflowInput(params);
  if (validationError) {
    mg30Store.status = validationError;
    return { ok: false };
  }

  mg30Store.appState = "loading";

  try {
    mg30Store.status =
      mode === "refine"
        ? "🎛 Refining patch with AI..."
        : MG30_MESSAGES.aiGenerateStart;

    const previousConfigBackup =
      mode === "refine" && refineInput.parsedBaseConfig
        ? structuredClone(refineInput.parsedBaseConfig)
        : null;

    const { generateConfig, refineConfig } = getOllamaActions();

    const generated =
      mode === "refine" && refineInput.parsedBaseConfig
        ? await refineConfig(
            refineInput.parsedBaseConfig,
            refineInput.refinementPrompt.trim(),
            settings,
          )
        : await generateConfig(
            createInput.songName.trim(),
            createInput.artistName.trim(),
            createInput.instrumentName.trim(),
            createInput.additionalInfo.trim(),
            settings,
          );

    const autoTitle = buildAutoTitle(mode, createInput, refineInput);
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
    const savedPresets = savePresetToLibrary(
      autoTitle,
      generated.config,
      notes,
    );

    if (mg30Store.isConnected) {
      const loaded = await mg30Store.loadPresetToDevice(
        generated.config,
        autoTitle,
        {
          postResetDelayMs: 0,
          completionDelayMs: 1200,
          errorPrefix: MG30_MESSAGES.aiLoadError,
        },
      );
      if (!loaded) {
        mg30Store.appState = "ready";
        return {
          ok: false,
          savedPresets,
          previousConfigBackup,
          nextBaseConfigJson: mode === "refine" ? formattedJson : undefined,
          nextBasePresetLabel: mode === "refine" ? autoTitle : undefined,
        };
      }
    } else {
      mg30Store.appState = "ready";
      mg30Store.status = `Saved "${autoTitle}". Connect MG-30 to load to device.`;
    }

    return {
      ok: true,
      savedPresets,
      previousConfigBackup,
      nextBaseConfigJson: mode === "refine" ? formattedJson : undefined,
      nextBasePresetLabel: mode === "refine" ? autoTitle : undefined,
      resetCreateForm: mode === "create",
      resetRefinePrompt: mode === "refine",
    };
  } catch (err) {
    console.error("AI Generate & Load Error:", err);
    mg30Store.appState = "ready";
    mg30Store.status = `${MG30_MESSAGES.aiLoadError}: ${err instanceof Error ? err.message : String(err)}`;
    return { ok: false };
  }
}
