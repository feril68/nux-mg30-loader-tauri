import type { MG30FullConfig } from "../mg30/types/mg30";
import type { AISettings } from "./storage";
import { MODEL_BASE_DICT, KNOB_SCALE } from "../mg30/constants";
import { invoke } from "@tauri-apps/api/core";
import { getMG30ValidationIssues, isMG30FullConfigLike } from "../mg30/mg30JsonValidation";

export type GeneratedAiPayload = {
  config: MG30FullConfig;
  additionalInfo: string;
};

type ParsedAiJson = Record<string, unknown>;

function isRecord(value: unknown): value is ParsedAiJson {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function injectConstantsIntoTemplate(template: string): string {
  return template
    .replace("{MODEL_BASE_DICT}", JSON.stringify(MODEL_BASE_DICT))
    .replace("{KNOB_SCALE}", JSON.stringify(KNOB_SCALE));
}

function buildFallbackPrompt(
  songName: string,
  artistName: string,
  instrumentName: string,
  additionalInfo: string,
): string {
  return [
    'You are the NUX MG-30 Gen 2 Tone Engineer. Output ONLY valid RFC 8259 JSON (no markdown fences) matching MG30FullConfig plus an "additionalInfo" markdown string.',
    `MODEL_BASE_DICT = ${JSON.stringify(MODEL_BASE_DICT)}`,
    `KNOB_SCALE = ${JSON.stringify(KNOB_SCALE)}`,
    "JOB:",
    `- Song: ${songName}`,
    `- Artist: ${artistName || "Unknown"}`,
    `- Instrument: ${instrumentName}`,
    `- Additional information: ${additionalInfo || "None"}`,
  ].join("\n");
}

function fillChatTemplate(
  template: string,
  songName: string,
  artistName: string,
  instrumentName: string,
  additionalInfo: string,
): string {
  return injectConstantsIntoTemplate(template)
    .replace("{song name}", songName)
    .replace("{artist name}", artistName || "Unknown")
    .replace("{instrument name}", instrumentName)
    .replace("{additional information}", additionalInfo || "None");
}

async function buildPrompt(
  songName: string,
  artistName: string,
  instrumentName: string,
  additionalInfo: string,
): Promise<string> {
  try {
    const rawTemplate = await invoke<string>("get_chat_template");
    return fillChatTemplate(rawTemplate, songName, artistName, instrumentName, additionalInfo);
  } catch {
    return buildFallbackPrompt(songName, artistName, instrumentName, additionalInfo);
  }
}

function buildRefinePrompt(
  currentConfig: MG30FullConfig,
  refinementInstruction: string,
  contextNotes = "",
): string {
  return [
    "You are the NUX MG-30 Gen 2 Tone Engineer. Refine the CURRENT_PRESET_JSON below according to the user's REFINEMENT_REQUEST.",
    "",
    "DICTIONARIES (strictly valid keys & ranges):",
    `MODEL_BASE_DICT = ${JSON.stringify(MODEL_BASE_DICT)}`,
    `KNOB_SCALE = ${JSON.stringify(KNOB_SCALE)}`,
    "",
    "STRICT RULES:",
    '1. Output ONLY raw, valid RFC 8259 JSON (no ``` fences, no comments, no trailing commas). Escape newlines inside "additionalInfo" as \\n.',
    "2. Preserve existing blocks, models, chainOrder, and parameters from CURRENT_PRESET_JSON unless the REFINEMENT_REQUEST calls for changing or adding them.",
    "3. Every model `name`, `ir.cabinetName`, `irMicType`, `irMicPosition`, and parameter key MUST exist in MODEL_BASE_DICT, with numeric values strictly inside KNOB_SCALE.",
    '4. `chainOrder` must always contain all 9 blocks: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"]. Set `reorderMode` to "stable" if `chainOrder` is non-default or any block uses `isSwap: true`; otherwise "fast".',
    '5. Include a top-level "additionalInfo" string summarizing what you changed and why.',
    "",
    "CURRENT_PRESET_JSON:",
    JSON.stringify(currentConfig, null, 2),
    "",
    `REFINEMENT_REQUEST: ${refinementInstruction}`,
    contextNotes ? `EXTRA CONTEXT: ${contextNotes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("AI response did not contain a valid JSON object.");
  }
  return candidate.slice(firstBrace, lastBrace + 1);
}

function normalizeGeneratedPayload(parsed: unknown): GeneratedAiPayload {
  if (!isRecord(parsed)) {
    throw new Error("AI response root must be a JSON object.");
  }

  const additionalInfo = typeof parsed.additionalInfo === "string" ? parsed.additionalInfo : "";

  const configCandidate: Record<string, unknown> = { ...parsed };
  delete configCandidate.additionalInfo;
  delete configCandidate.presetName;

  if (!isMG30FullConfigLike(configCandidate)) {
    const issues = getMG30ValidationIssues(configCandidate);
    throw new Error(
      issues.length > 0
        ? `Invalid MG-30 config: ${issues.slice(0, 3).join("; ")}`
        : "AI output did not match MG-30 preset structure.",
    );
  }

  return {
    config: configCandidate as MG30FullConfig,
    additionalInfo,
  };
}

/**
 * Client-side guard on provider calls. The Rust side has its own timeout, but
 * an unanswered IPC call would otherwise leave the UI in its busy state forever.
 */
export const AI_REQUEST_TIMEOUT_MS = 100_000;
/** Thinking mode is slower than a plain completion; the backend allows 180 s. */
export const DEEPSEEK_REQUEST_TIMEOUT_MS = 190_000;

function invokeWithTimeout<T>(
  command: string,
  payload: Record<string, unknown>,
  timeoutMs = AI_REQUEST_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `The AI provider did not answer within ${Math.round(
            AI_REQUEST_TIMEOUT_MS / 1000,
          )} seconds. Check that it is reachable, then try again.`,
        ),
      );
    }, timeoutMs);

    invoke<T>(command, payload).then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function runPromptAgainstProvider(
  prompt: string,
  settings: AISettings,
): Promise<GeneratedAiPayload> {
  const res =
    settings.provider === "gemini"
      ? await invokeWithTimeout<{ response: string }>("gemini_generate", {
          payload: {
            apiKey: settings.geminiApiKey.trim(),
            model: settings.geminiModel.trim() || "gemini-2.5-flash",
            prompt,
          },
        })
      : settings.provider === "deepseek"
        ? await invokeWithTimeout<{ response: string }>(
            "deepseek_generate",
            {
              payload: {
                apiKey: (settings.deepseekApiKey ?? "").trim(),
                model: settings.deepseekModel?.trim() || "deepseek-flash",
                prompt,
                thinking: settings.deepseekThinking ?? "high",
              },
            },
            DEEPSEEK_REQUEST_TIMEOUT_MS,
          )
        : await invokeWithTimeout<{ response: string }>("ollama_generate", {
            payload: {
              model: settings.ollamaModel.trim() || "mg30-ai",
              prompt,
            },
          });

  const parsed = JSON.parse(extractJsonObject(res.response)) as unknown;
  return normalizeGeneratedPayload(parsed);
}

export function useOllama() {
  async function generateConfig(
    songName: string,
    artistName: string,
    instrumentName: string,
    additionalInfo: string,
    settings: AISettings,
  ): Promise<GeneratedAiPayload> {
    const prompt = await buildPrompt(songName, artistName, instrumentName, additionalInfo);
    return runPromptAgainstProvider(prompt, settings);
  }

  async function refineConfig(
    currentConfig: MG30FullConfig,
    refinementInstruction: string,
    settings: AISettings,
    contextNotes = "",
  ): Promise<GeneratedAiPayload> {
    const prompt = buildRefinePrompt(currentConfig, refinementInstruction, contextNotes);
    return runPromptAgainstProvider(prompt, settings);
  }

  return { generateConfig, refineConfig };
}

export async function buildWebChatPrompt(
  songName: string,
  artistName: string,
  instrumentName: string,
  additionalInfo: string,
): Promise<string> {
  try {
    const rawTemplate = await invoke<string>("get_chat_reasoning_template");
    return fillChatTemplate(rawTemplate, songName, artistName, instrumentName, additionalInfo);
  } catch {
    return buildFallbackPrompt(songName, artistName, instrumentName, additionalInfo);
  }
}

export function buildWebChatRefinePrompt(
  currentConfig: MG30FullConfig,
  refinementInstruction: string,
): string {
  return [
    buildRefinePrompt(currentConfig, refinementInstruction),
    "",
    "Output Section 1 (brief Markdown summary of changes) and Section 2 (ONE ```json code block without `additionalInfo` inside the JSON).",
  ].join("\n");
}
