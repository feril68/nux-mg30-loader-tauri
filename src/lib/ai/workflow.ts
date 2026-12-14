import { useOllama } from "$lib/ai/generator";
import type { AISettings } from "$lib/ai/storage";
import type { ActivityMessage } from "$lib/mg30/activity";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import { composePresetName } from "$lib/mg30/presetLibrary";
import type { SavedPreset } from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";
import { loadGeneratedPatch, persistGeneratedPatch } from "$lib/ai/patchLifecycle";
import { applySafety, describeChanges, type SafetyReport } from "$lib/ai/presetSafety";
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
  /** Tone-safety outcome for the generated patch, when anything was reported. */
  safety?: SafetyReport;
}

/**
 * Reports what tone safety did, and offers the untouched model output in one
 * click so a repaired patch can be compared with what the AI actually wrote.
 */
function notifySafetyOutcome(report: SafetyReport, originalConfig: MG30FullConfig, name: string) {
  if (report.changes.length === 0) {
    if (report.issues.length === 0) return;
    mg30Store.notify(
      "info",
      `Tone safety: ${report.issues.length} notice${report.issues.length === 1 ? "" : "s"} (${report.issues[0].message})`,
    );
    return;
  }

  const useOriginal = () => {
    if (!mg30Store.isConnected) {
      mg30Store.notify("warning", "Connect the MG-30 to load the original, unadjusted patch.");
      return;
    }
    void mg30Store.loadPresetToDevice(originalConfig, name, { completionDelayMs: 200 });
    mg30Store.notify("info", "Loaded the AI output without tone-safety adjustments.");
  };

  mg30Store.notify(
    "info",
    `Tone safety adjusted ${report.changes.length} value${report.changes.length === 1 ? "" : "s"} (${describeChanges(report.changes)}). Character: ${report.character}.`,
    { actionLabel: "USE ORIGINAL", action: useOriginal },
  );
}

function getOllamaActions() {
  return useOllama();
}

/** The model as it appears in a preset name, e.g. `deepseek-flash`. */
function modelLabel(settings: AISettings): string {
  if (settings.provider === "gemini") return settings.geminiModel.trim() || "gemini";
  if (settings.provider === "deepseek") return settings.deepseekModel?.trim() || "deepseek";
  return settings.ollamaModel.trim() || "ollama";
}

/**
 * Preset names follow `Artist - Song - Instrument - Model`, which is what makes
 * the patch list searchable and sortable by artist.
 */
function buildAutoTitle(
  mode: LoaderMode,
  createInput: CreateToneInput,
  refineInput: RefinePatchInput,
  settings: AISettings,
): string {
  if (mode === "refine") {
    return composePresetName({ song: `${refineInput.basePresetLabel} (Refined)` });
  }
  return composePresetName({
    artist: createInput.artistName,
    song: createInput.songName,
    instrument: createInput.instrumentName,
    aiModel: modelLabel(settings),
  });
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

  if (settings.provider === "deepseek" && !(settings.deepseekApiKey ?? "").trim()) {
    return { kind: "warning", text: "A DeepSeek API key is required" };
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

    const requestText =
      mode === "refine"
        ? `${createInput.songName} ${createInput.artistName} ${createInput.instrumentName} ${refineInput.refinementPrompt}`
        : `${createInput.songName} ${createInput.artistName} ${createInput.instrumentName} ${createInput.additionalInfo}`;

    const safety = applySafety(generated.config, {
      requestText,
      character: settings.character ?? "auto",
      mode: settings.safetyMode ?? "repair",
    });
    const safeConfig = safety.config;

    const autoTitle = buildAutoTitle(mode, createInput, refineInput, settings);
    const persisted = await persistGeneratedPatch(autoTitle, { ...generated, config: safeConfig });

    if (operation.cancelled) return { ok: false };

    const loadResult = await loadGeneratedPatch(safeConfig, autoTitle);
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
    } else {
      notifySafetyOutcome(safety.report, generated.config, autoTitle);
    }

    return {
      ok: true,
      safety: safety.report,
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
