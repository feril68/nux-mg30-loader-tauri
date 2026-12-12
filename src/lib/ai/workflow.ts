import { useOllama } from "$lib/ai/generator";
import type { AISettings } from "$lib/ai/storage";
import type { ActivityMessage } from "$lib/mg30/activity";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import type { SavedPreset } from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";
import { loadGeneratedPatch, persistGeneratedPatch } from "$lib/ai/patchLifecycle";
export { revertPreviousAiConfig } from "$lib/ai/patchLifecycle";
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
  const artistPrefix = createInput.artistName.trim() ? `${createInput.artistName.trim()} - ` : "";
  return `${artistPrefix}${createInput.songName.trim()} (${createInput.instrumentName.trim()})`;
}

export function appendQuickTweak(existingPrompt: string, tweak: string): string {
  const trimmed = existingPrompt.trim();
  return trimmed ? `${trimmed}; ${tweak.toLowerCase()}` : tweak;
}

export function validateAiWorkflowInput(params: RunAiWorkflowParams): ActivityMessage | null {
  const { mode, settings, createInput, refineInput } = params;

  if (settings.provider === "gemini" && !settings.geminiApiKey.trim()) {
    return { kind: "warning", text: "A Gemini API key is required" };
  }

  if (mode === "create" && (!createInput.songName.trim() || !createInput.instrumentName.trim())) {
    return { kind: "warning", text: MG30_MESSAGES.aiValidationError };
  }

  if (mode === "refine") {
    if (!refineInput.parsedBaseConfig) {
      return {
        kind: "warning",
        text: "Select or paste a valid MG-30 JSON config to refine",
      };
    }
    if (!refineInput.refinementPrompt.trim()) {
      return {
        kind: "warning",
        text: "Describe how you want to refine the tone",
      };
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

  const validationIssue = validateAiWorkflowInput(params);
  if (validationIssue) {
    mg30Store.notify(validationIssue.kind, validationIssue.text);
    return { ok: false };
  }

  mg30Store.appState = "loading";
  const operation = mg30Store.beginOperation("Generating a patch");

  try {
    mg30Store.notify(
      "info",
      mode === "refine" ? MG30_MESSAGES.aiRefining : MG30_MESSAGES.aiGenerateStart,
    );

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

    // The user may have cancelled while the provider was thinking: drop the
    // result instead of saving and loading a patch they walked away from.
    if (operation.cancelled) return { ok: false };

    const autoTitle = buildAutoTitle(mode, createInput, refineInput);
    const persisted = await persistGeneratedPatch(autoTitle, generated);

    if (operation.cancelled) return { ok: false };

    const loadResult = await loadGeneratedPatch(generated.config, autoTitle);
    if (loadResult === "failed") {
      return {
        ok: false,
        savedPresets: persisted.savedPresets,
        previousConfigBackup,
        nextBaseConfigJson: mode === "refine" ? persisted.formattedJson : undefined,
        nextBasePresetLabel: mode === "refine" ? autoTitle : undefined,
      };
    }

    // A durability problem outranks the "loaded" confirmation.
    if (persisted.warning) {
      mg30Store.notify("warning", persisted.warning);
    }

    return {
      ok: true,
      savedPresets: persisted.savedPresets,
      previousConfigBackup,
      nextBaseConfigJson: mode === "refine" ? persisted.formattedJson : undefined,
      nextBasePresetLabel: mode === "refine" ? autoTitle : undefined,
      resetCreateForm: mode === "create",
      resetRefinePrompt: mode === "refine",
    };
  } catch (err) {
    if (!operation.cancelled) {
      console.error("AI Generate & Load Error:", err);
      mg30Store.notify(
        "error",
        `${MG30_MESSAGES.aiLoadError}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return { ok: false };
  } finally {
    // Whatever happened, the UI must never stay stuck in its busy state.
    mg30Store.endOperation(operation);
    if (mg30Store.appState === "loading") {
      mg30Store.appState = "ready";
    }
  }
}
