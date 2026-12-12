import { invoke } from "@tauri-apps/api/core";

export type AIProvider = "gemini" | "ollama";

export interface AISettings {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  ollamaModel: string;
}

export interface AISettingsLoadResult {
  settings: AISettings;
  /** True when the key came from (or was moved to) the OS credential store. */
  keyFromKeyring: boolean;
}

export interface AISettingsSaveResult {
  settings: AISettings;
  /** Set when the key had to stay in web storage because the keyring failed. */
  warning?: string;
}

const AI_SETTINGS_STORAGE_KEY = "mg30_ai_settings";
const ADDITIONAL_INFO_STORAGE_KEY = "mg30_ai_additional_info";
const GENERATED_JSON_STORAGE_KEY = "mg30_ai_generated_json";

/** Account name of the Gemini key in the OS credential store. */
export const GEMINI_KEY_ACCOUNT = "gemini-api-key";

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getDefaultAISettings(): AISettings {
  return {
    provider: "gemini",
    geminiApiKey: "",
    geminiModel: "gemini-2.5-flash",
    ollamaModel: "mg30-ai",
  };
}

function readStoredSettings(): Partial<AISettings> {
  if (!canUseStorage()) return {};
  try {
    const raw = window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function normaliseSettings(stored: Partial<AISettings>, apiKey: string): AISettings {
  const defaults = getDefaultAISettings();
  const modelValue = (value: unknown, fallback: string): string =>
    typeof value === "string" && value.trim() ? value.trim() : fallback;

  return {
    provider: stored.provider === "ollama" ? "ollama" : "gemini",
    geminiApiKey: apiKey,
    geminiModel: modelValue(stored.geminiModel, defaults.geminiModel),
    ollamaModel: modelValue(stored.ollamaModel, defaults.ollamaModel),
  };
}

/**
 * Writes the non-secret settings. The API key is deliberately never persisted
 * here: it belongs in the OS credential store.
 */
function writeStoredSettings(settings: AISettings, includeKey: boolean): void {
  if (!canUseStorage()) return;
  try {
    const { geminiApiKey, ...rest } = settings;
    const payload = includeKey ? { ...rest, geminiApiKey } : rest;
    window.localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage full or unavailable: settings stay in memory */
  }
}

async function readKeyFromKeyring(): Promise<string | null | "unavailable"> {
  try {
    return await invoke<string | null>("secret_get", { account: GEMINI_KEY_ACCOUNT });
  } catch {
    return "unavailable";
  }
}

/**
 * Loads the AI settings, taking the API key from the OS credential store when
 * it is available. A key left in web storage by an older version is moved over
 * and then removed from there.
 */
export async function loadAISettings(): Promise<AISettingsLoadResult> {
  const stored = readStoredSettings();
  const legacyKey = typeof stored.geminiApiKey === "string" ? stored.geminiApiKey.trim() : "";

  const keyringValue = await readKeyFromKeyring();
  if (keyringValue === "unavailable") {
    return {
      settings: normaliseSettings(stored, legacyKey),
      keyFromKeyring: false,
    };
  }

  if (keyringValue) {
    return {
      settings: normaliseSettings(stored, keyringValue),
      keyFromKeyring: true,
    };
  }

  if (legacyKey) {
    // First run after the upgrade: move the key out of web storage.
    try {
      await invoke("secret_set", { account: GEMINI_KEY_ACCOUNT, value: legacyKey });
      writeStoredSettings(normaliseSettings(stored, legacyKey), false);
      return {
        settings: normaliseSettings(stored, legacyKey),
        keyFromKeyring: true,
      };
    } catch {
      return {
        settings: normaliseSettings(stored, legacyKey),
        keyFromKeyring: false,
      };
    }
  }

  return { settings: normaliseSettings(stored, ""), keyFromKeyring: false };
}

/**
 * Stores the settings. The key goes to the OS credential store; if that is
 * unavailable it stays in web storage so the app keeps working, and the caller
 * is told why.
 */
export async function saveAISettings(settings: AISettings): Promise<AISettingsSaveResult> {
  const normalised = normaliseSettings(
    {
      provider: settings.provider,
      geminiModel: settings.geminiModel,
      ollamaModel: settings.ollamaModel,
    },
    typeof settings.geminiApiKey === "string" ? settings.geminiApiKey.trim() : "",
  );

  let keyringError: string | null = null;
  try {
    if (normalised.geminiApiKey) {
      await invoke("secret_set", {
        account: GEMINI_KEY_ACCOUNT,
        value: normalised.geminiApiKey,
      });

      // Read it back before trusting the store: a keychain that accepts writes
      // and silently drops them would otherwise cost the user their key at the
      // next launch, which is exactly what a mock store does.
      const kept = await invoke<string | null>("secret_get", { account: GEMINI_KEY_ACCOUNT });
      if (kept !== normalised.geminiApiKey) {
        throw new Error("the keychain did not keep the key");
      }
    } else {
      await invoke("secret_delete", { account: GEMINI_KEY_ACCOUNT }).catch(() => undefined);
    }
  } catch (error) {
    keyringError = error instanceof Error ? error.message : String(error);
  }

  writeStoredSettings(normalised, keyringError !== null);

  return keyringError === null
    ? { settings: normalised }
    : {
        settings: normalised,
        warning: `The API key could not be stored in the system keychain (${keyringError}); it was kept in local storage instead.`,
      };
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
