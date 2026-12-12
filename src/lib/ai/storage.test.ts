// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import {
  GEMINI_KEY_ACCOUNT,
  getDefaultAISettings,
  loadAdditionalInfo,
  loadAISettings,
  loadGeneratedJsonOutput,
  saveAdditionalInfo,
  saveAISettings,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";

const SETTINGS_KEY = "mg30_ai_settings";

/** A tiny stand-in for the OS credential store. */
function createKeyring() {
  const entries = new Map<string, string>();
  invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    const account = String(args?.account ?? "");
    switch (command) {
      case "secret_get":
        return entries.get(account) ?? null;
      case "secret_set":
        entries.set(account, String(args?.value ?? ""));
        return undefined;
      case "secret_delete":
        entries.delete(account);
        return undefined;
      default:
        throw new Error(`Unexpected command: ${command}`);
    }
  });
  return entries;
}

describe("AI settings storage", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("returns defaults when settings are absent or malformed", async () => {
    createKeyring();

    await expect(loadAISettings()).resolves.toEqual({
      settings: getDefaultAISettings(),
      keyFromKeyring: false,
    });

    localStorage.setItem(SETTINGS_KEY, "{");
    await expect(loadAISettings()).resolves.toMatchObject({
      settings: getDefaultAISettings(),
    });
  });

  it("stores the API key in the keychain and not in web storage", async () => {
    const keyring = createKeyring();

    const saved = await saveAISettings({
      provider: "ollama",
      geminiApiKey: "  secret  ",
      geminiModel: "  ",
      ollamaModel: " local-model ",
    });

    expect(saved.settings).toEqual({
      provider: "ollama",
      geminiApiKey: "secret",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "local-model",
    });
    expect(keyring.get(GEMINI_KEY_ACCOUNT)).toBe("secret");
    expect(localStorage.getItem(SETTINGS_KEY)).not.toContain("secret");
    expect(localStorage.getItem(SETTINGS_KEY)).toContain("local-model");
  });

  it("loads the key back from the keychain", async () => {
    createKeyring();
    await saveAISettings({
      provider: "gemini",
      geminiApiKey: "stored-key",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "mg30-ai",
    });

    const loaded = await loadAISettings();

    expect(loaded.settings.geminiApiKey).toBe("stored-key");
    expect(loaded.keyFromKeyring).toBe(true);
  });

  it("moves a key left in web storage by an older version into the keychain", async () => {
    const keyring = createKeyring();
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        provider: "gemini",
        geminiApiKey: "legacy-key",
        geminiModel: "gemini-2.5-flash",
        ollamaModel: "mg30-ai",
      }),
    );

    const loaded = await loadAISettings();

    expect(loaded.settings.geminiApiKey).toBe("legacy-key");
    expect(loaded.keyFromKeyring).toBe(true);
    expect(keyring.get(GEMINI_KEY_ACCOUNT)).toBe("legacy-key");
    expect(localStorage.getItem(SETTINGS_KEY)).not.toContain("legacy-key");
  });

  it("falls back to web storage when there is no keychain", async () => {
    invokeMock.mockRejectedValue(new Error("command not found"));
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        provider: "gemini",
        geminiApiKey: "browser-key",
        geminiModel: "gemini-2.5-flash",
        ollamaModel: "mg30-ai",
      }),
    );

    const loaded = await loadAISettings();
    expect(loaded.settings.geminiApiKey).toBe("browser-key");
    expect(loaded.keyFromKeyring).toBe(false);

    const saved = await saveAISettings({
      provider: "gemini",
      geminiApiKey: "new-key",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "mg30-ai",
    });

    expect(saved.warning).toContain("system keychain");
    expect(localStorage.getItem(SETTINGS_KEY)).toContain("new-key");
  });

  it("keeps the key in local storage when the keychain silently drops it", async () => {
    // A store that accepts writes but does not keep them (keyring's mock store
    // does exactly this) must not be trusted with the only copy of the key.
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "secret_get") return null;
      return undefined;
    });

    const saved = await saveAISettings({
      provider: "gemini",
      geminiApiKey: "dropped-key",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "mg30-ai",
    });

    expect(saved.warning).toContain("did not keep the key");
    expect(localStorage.getItem(SETTINGS_KEY)).toContain("dropped-key");

    const loaded = await loadAISettings();
    expect(loaded.settings.geminiApiKey).toBe("dropped-key");
  });

  it("removes the stored key when it is cleared", async () => {
    const keyring = createKeyring();
    await saveAISettings({
      provider: "gemini",
      geminiApiKey: "to-remove",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "mg30-ai",
    });

    await saveAISettings({
      provider: "gemini",
      geminiApiKey: "",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "mg30-ai",
    });

    expect(keyring.has(GEMINI_KEY_ACCOUNT)).toBe(false);
  });

  it("persists additional info and generated JSON independently", () => {
    saveAdditionalInfo("tone notes");
    saveGeneratedJsonOutput('{"amp":{}}');

    expect(loadAdditionalInfo()).toBe("tone notes");
    expect(loadGeneratedJsonOutput()).toBe('{"amp":{}}');
  });
});
