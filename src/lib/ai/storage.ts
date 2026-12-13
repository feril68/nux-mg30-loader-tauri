import { invoke } from "@tauri-apps/api/core";

export type AIProvider = "gemini" | "ollama" | "deepseek";
export type PatchSafetyMode = "repair" | "warn" | "off";
export type PatchCharacter = "auto" | "clean" | "driven" | "lofi";
export type DeepSeekThinking = "off" | "low" | "high" | "max";

export interface AISettings {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  ollamaModel: string;
  /** Cloud provider key; kept in the OS credential store like the Gemini one. */
  deepseekApiKey?: string;
  deepseekModel?: string;
  /** DeepSeek thinking mode effort; "off" disables the chain of thought. */
  deepseekThinking?: DeepSeekThinking;
  /** What tone safety may do to a generated patch (defaults to repair). */
  safetyMode?: PatchSafetyMode;
  /** The character the request is aiming for (defaults to auto-detection). */
  character?: PatchCharacter;
}

export interface AISettingsLoadResult {
  settings: AISettings;
  /** True when at least one key came from (or was moved to) the credential store. */
  keyFromKeyring: boolean;
}

export interface AISettingsSaveResult {
  settings: AISettings;
  /** Set when a key had to stay in web storage because the keyring failed. */
  warning?: string;
}

const AI_SETTINGS_STORAGE_KEY = "mg30_ai_settings";
const ADDITIONAL_INFO_STORAGE_KEY = "mg30_ai_additional_info";
const GENERATED_JSON_STORAGE_KEY = "mg30_ai_generated_json";

/** Account names in the OS credential store. */
export const GEMINI_KEY_ACCOUNT = "gemini-api-key";
export const DEEPSEEK_KEY_ACCOUNT = "deepseek-api-key";

interface CloudKey {
  account: string;
  /** Settings field that holds the key while the keyring is unavailable. */
  field: "geminiApiKey" | "deepseekApiKey";
}

const CLOUD_KEYS: CloudKey[] = [
  { account: GEMINI_KEY_ACCOUNT, field: "geminiApiKey" },
  { account: DEEPSEEK_KEY_ACCOUNT, field: "deepseekApiKey" },
];

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getDefaultAISettings(): AISettings {
  return {
    provider: "gemini",
    geminiApiKey: "",
    geminiModel: "gemini-2.5-flash",
    ollamaModel: "mg30-ai",
    deepseekApiKey: "",
    deepseekModel: "deepseek-flash",
    deepseekThinking: "high",
    safetyMode: "repair",
    character: "auto",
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

function normaliseSettings(stored: Partial<AISettings>, keys: AISettings): AISettings {
  const defaults = getDefaultAISettings();
  const textValue = (value: unknown, fallback: string): string =>
    typeof value === "string" && value.trim() ? value.trim() : fallback;

  return {
    provider:
      stored.provider === "ollama" || stored.provider === "deepseek" ? stored.provider : "gemini",
    geminiApiKey: keys.geminiApiKey,
    geminiModel: textValue(stored.geminiModel, defaults.geminiModel),
    ollamaModel: textValue(stored.ollamaModel, defaults.ollamaModel),
    deepseekApiKey: keys.deepseekApiKey,
    deepseekModel: textValue(stored.deepseekModel, defaults.deepseekModel ?? "deepseek-flash"),
    deepseekThinking:
      stored.deepseekThinking === "off" ||
      stored.deepseekThinking === "low" ||
      stored.deepseekThinking === "max"
        ? stored.deepseekThinking
        : "high",
    safetyMode:
      stored.safetyMode === "warn" || stored.safetyMode === "off" ? stored.safetyMode : "repair",
    character:
      stored.character === "clean" || stored.character === "driven" || stored.character === "lofi"
        ? stored.character
        : "auto",
  };
}

/** Persists everything except the keys, which belong in the credential store. */
function writeStoredSettings(settings: AISettings, includeKeys: boolean): void {
  if (!canUseStorage()) return;
  try {
    const { geminiApiKey, deepseekApiKey, ...rest } = settings;
    const payload = includeKeys ? { ...rest, geminiApiKey, deepseekApiKey } : rest;
    window.localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage full or unavailable: settings stay in memory */
  }
}

async function readSecret(account: string): Promise<string | null | "unavailable"> {
  try {
    return await invoke<string | null>("secret_get", { account });
  } catch {
    return "unavailable";
  }
}

async function writeSecretChecked(account: string, value: string): Promise<string | null> {
  try {
    await invoke("secret_set", { account, value });
    // Read it back before trusting the store: a keychain that accepts writes and
    // silently drops them would otherwise cost the user their key silently.
    const kept = await invoke<string | null>("secret_get", { account });
    return kept === value ? null : "the keychain did not keep the key";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Loads the AI settings, taking cloud keys from the OS credential store when it
 * is available. Keys left in web storage by an older version are moved over.
 */
export async function loadAISettings(): Promise<AISettingsLoadResult> {
  const stored = readStoredSettings();
  const keys: AISettings = {
    ...getDefaultAISettings(),
    geminiApiKey: typeof stored.geminiApiKey === "string" ? stored.geminiApiKey.trim() : "",
    deepseekApiKey: typeof stored.deepseekApiKey === "string" ? stored.deepseekApiKey.trim() : "",
  };

  let keyFromKeyring = false;
  let keyringAvailable = true;

  for (const { account, field } of CLOUD_KEYS) {
    const storedKey = keys[field] ?? "";
    const keyringValue = await readSecret(account);

    if (keyringValue === "unavailable") {
      keyringAvailable = false;
      continue;
    }

    if (keyringValue) {
      keys[field] = keyringValue;
      keyFromKeyring = true;
      continue;
    }

    if (storedKey) {
      const error = await writeSecretChecked(account, storedKey);
      if (error) continue;
      keyFromKeyring = true;
    }
  }

  const settings = normaliseSettings(stored, keys);
  // Drop plaintext keys once the credential store has them.
  if (keyringAvailable && keyFromKeyring) {
    writeStoredSettings(settings, false);
  }

  return { settings, keyFromKeyring };
}

/**
 * Stores the settings. Cloud keys go to the OS credential store; if that is
 * unavailable they stay in web storage so the app keeps working, and the caller
 * is told why.
 */
export async function saveAISettings(settings: AISettings): Promise<AISettingsSaveResult> {
  const normalised = normaliseSettings(
    {
      provider: settings.provider,
      geminiModel: settings.geminiModel,
      ollamaModel: settings.ollamaModel,
      deepseekModel: settings.deepseekModel,
      deepseekThinking: settings.deepseekThinking,
      safetyMode: settings.safetyMode,
      character: settings.character,
    },
    {
      ...getDefaultAISettings(),
      geminiApiKey: (settings.geminiApiKey ?? "").trim(),
      deepseekApiKey: (settings.deepseekApiKey ?? "").trim(),
    },
  );

  const failures: string[] = [];

  for (const { account, field } of CLOUD_KEYS) {
    const value = normalised[field] ?? "";
    if (!value) {
      await invoke("secret_delete", { account }).catch(() => undefined);
      continue;
    }
    const error = await writeSecretChecked(account, value);
    if (error) failures.push(error);
  }

  writeStoredSettings(normalised, failures.length > 0);

  return failures.length === 0
    ? { settings: normalised }
    : {
        settings: normalised,
        warning: `The API key could not be stored in the system keychain (${failures[0]}); it was kept in local storage instead.`,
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
