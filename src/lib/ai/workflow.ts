import {
  buildWebChatPrompt,
  buildWebChatRefinePrompt,
  useOllama,
} from "$lib/ai/generator";
import {
  type AISettings,
  loadGeneratedJsonOutput,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import {
  type SavedPreset,
  loadSavedPresets,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";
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

export interface BaseConfigSelection {
  savedPresets: SavedPreset[];
  selectedBasePresetId: string;
  baseConfigJson: string;
  basePresetLabel: string;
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

  const found = savedPresets.find((p) => p.id === selectedBasePresetId);
  if (!found) {
    return { baseConfigJson: currentJson, basePresetLabel: currentLabel };
  }

  return {
    baseConfigJson: JSON.stringify(found.config, null, 2),
    basePresetLabel: found.name,
  };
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

async function writeClipboardText(text: string): Promise<void> {
  if (!navigator?.clipboard?.writeText) {
    throw new Error("Clipboard API unavailable in this environment");
  }
  await navigator.clipboard.writeText(text);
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
    await writeClipboardText(prompt);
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
  await writeClipboardText(prompt);
  return "📋 Prompt copied! Paste into Gemini/ChatGPT, then paste the reply in JSON Loader";
}
