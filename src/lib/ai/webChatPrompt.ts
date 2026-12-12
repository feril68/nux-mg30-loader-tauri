import { buildWebChatPrompt, buildWebChatRefinePrompt } from "$lib/ai/generator";
import type { ActivityMessage } from "$lib/mg30/activity";
import type { CreateToneInput, LoaderMode, RefinePatchInput } from "$lib/ai/workflow";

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

/**
 * Copies a ready-to-paste prompt. Returns the message (with its tone) to show,
 * rather than writing to the app state directly.
 */
export async function copyAiWebChatPrompt(params: WebChatPromptParams): Promise<ActivityMessage> {
  const { mode, createInput, refineInput } = params;

  if (mode === "refine") {
    if (!refineInput.parsedBaseConfig || !refineInput.refinementPrompt.trim()) {
      return {
        kind: "warning",
        text: "Provide a valid base JSON and refinement request first",
      };
    }
    const prompt = buildWebChatRefinePrompt(
      refineInput.parsedBaseConfig,
      refineInput.refinementPrompt.trim(),
    );
    await writeClipboardText(prompt);
    return {
      kind: "success",
      text: "Refine prompt copied. Paste it into Gemini or ChatGPT",
    };
  }

  if (!createInput.songName.trim() || !createInput.instrumentName.trim()) {
    return {
      kind: "warning",
      text: "Enter a song and instrument before copying the prompt",
    };
  }

  const prompt = await buildWebChatPrompt(
    createInput.songName.trim(),
    createInput.artistName.trim(),
    createInput.instrumentName.trim(),
    createInput.additionalInfo.trim(),
  );
  await writeClipboardText(prompt);
  return {
    kind: "success",
    text: "Prompt copied. Paste the reply back into the JSON Loader",
  };
}
