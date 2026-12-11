export type AIProvider = "gemini" | "ollama";

export interface AISettings {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  ollamaModel: string;
}

const AI_SETTINGS_STORAGE_KEY = "mg30_ai_settings";
const ADDITIONAL_INFO_STORAGE_KEY = "mg30_ai_additional_info";
const GENERATED_JSON_STORAGE_KEY = "mg30_ai_generated_json";

function canUseStorage(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

export function getDefaultAISettings(): AISettings {
  return {
    provider: "gemini",
    geminiApiKey: "",
    geminiModel: "gemini-2.5-flash",
    ollamaModel: "mg30-ai",
  };
}

export function loadAISettings(): AISettings {
  const defaults = getDefaultAISettings();
  if (!canUseStorage()) return defaults;
  try {
    const raw = window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return {
      provider: parsed.provider === "ollama" ? "ollama" : "gemini",
      geminiApiKey:
        typeof parsed.geminiApiKey === "string"
          ? parsed.geminiApiKey
          : defaults.geminiApiKey,
      geminiModel:
        typeof parsed.geminiModel === "string" && parsed.geminiModel.trim()
          ? parsed.geminiModel
          : defaults.geminiModel,
      ollamaModel:
        typeof parsed.ollamaModel === "string" && parsed.ollamaModel.trim()
          ? parsed.ollamaModel
          : defaults.ollamaModel,
    };
  } catch {
    return defaults;
  }
}

export function saveAISettings(settings: AISettings): AISettings {
  const normalized: AISettings = {
    provider: settings.provider === "ollama" ? "ollama" : "gemini",
    geminiApiKey: settings.geminiApiKey.trim(),
    geminiModel:
      settings.geminiModel.trim() || getDefaultAISettings().geminiModel,
    ollamaModel:
      settings.ollamaModel.trim() || getDefaultAISettings().ollamaModel,
  };
  if (canUseStorage()) {
    window.localStorage.setItem(
      AI_SETTINGS_STORAGE_KEY,
      JSON.stringify(normalized),
    );
  }
  return normalized;
}

export function loadAdditionalInfo(): string {
  if (!canUseStorage()) return "";
  return window.localStorage.getItem(ADDITIONAL_INFO_STORAGE_KEY) ?? "";
}

export function saveAdditionalInfo(value: string): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(ADDITIONAL_INFO_STORAGE_KEY, value);
}

export function loadGeneratedJsonOutput(): string {
  if (!canUseStorage()) return "";
  return window.localStorage.getItem(GENERATED_JSON_STORAGE_KEY) ?? "";
}

export function saveGeneratedJsonOutput(value: string): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(GENERATED_JSON_STORAGE_KEY, value);
}
