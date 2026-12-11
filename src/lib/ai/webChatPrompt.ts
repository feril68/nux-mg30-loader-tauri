import {
  buildWebChatPrompt,
  buildWebChatRefinePrompt,
} from "$lib/ai/generator";
import type {
  CreateToneInput,
  LoaderMode,
  RefinePatchInput,
} from "$lib/ai/workflow";

interface WebChatPromptParams {
  mode: LoaderMode;
  createInput: CreateToneInput;
  refineInput: RefinePatchInput;
}

async function writeClipboardText(text: string): Promise<void> {
  if (!navigator?.clipboard?.writeText) {
    throw new Error("Clipboard API unavailable in this environment");
  }
  await navigator.clipboard.writeText(text);
}

export async function copyAiWebChatPrompt(
  params: WebChatPromptParams,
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
