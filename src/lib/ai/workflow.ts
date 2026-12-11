import { goto } from "$app/navigation";
import {
  buildWebChatPrompt,
  buildWebChatRefinePrompt,
  useOllama,
} from "$lib/ai/generator";
import {
  type AISettings,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import { type SavedPreset, savePresetToLibrary } from "$lib/mg30/presetLibrary";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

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

const { generateConfig, refineConfig } = useOllama();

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

    const generated =
      mode === "refine" && refineInput.parsedBaseConfig
        ? await refineConfig(
            refineInput.parsedBaseConfig,
            refineInput.refinementPrompt.trim(),
            settings,
          )
        : await generateConfig(
            createInput.songName,
            createInput.artistName,
            createInput.instrumentName,
            createInput.additionalInfo,
            settings,
          );

    const autoTitle =
      mode === "refine"
        ? `${refineInput.basePresetLabel} (Refined)`
        : `${createInput.artistName ? createInput.artistName + " - " : ""}${createInput.songName} (${createInput.instrumentName})`;

    const formattedJson = JSON.stringify(
      { ...generated.config, additionalInfo: generated.additionalInfo },
      null,
      2,
    );

    saveAdditionalInfo(
      generated.additionalInfo?.trim() ||
        "No additionalInfo was provided by AI.",
    );
    saveGeneratedJsonOutput(formattedJson);
    const savedPresets = savePresetToLibrary(
      autoTitle,
      generated.config,
      generated.additionalInfo,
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

    await goto("/ai-info");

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

export async function copyAiWebChatPrompt(
  params: RunAiWorkflowParams,
): Promise<string> {
  const { mode, createInput, refineInput } = params;

  if (mode === "refine") {
    if (!refineInput.parsedBaseConfig || !refineInput.refinementPrompt.trim()) {
      return "⛔ Provide a valid base JSON and refinement request first";
    }
    const prompt = buildWebChatRefinePrompt(
      refineInput.parsedBaseConfig,
      refineInput.refinementPrompt.trim(),
    );
    await navigator.clipboard.writeText(prompt);
    return "📋 Refine prompt copied! Paste into Gemini/ChatGPT";
  }

  if (!createInput.songName.trim() || !createInput.instrumentName.trim()) {
    return "⛔ Enter Song and Instrument before copying prompt";
  }

  const prompt = await buildWebChatPrompt(
    createInput.songName.trim(),
    createInput.artistName.trim(),
    createInput.instrumentName.trim(),
    createInput.additionalInfo.trim(),
  );
  await navigator.clipboard.writeText(prompt);
  return "📋 Prompt copied! Paste into Gemini/ChatGPT, then paste the reply in JSON Loader";
}
