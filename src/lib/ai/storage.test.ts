// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import {
  getDefaultAISettings,
  loadAISettings,
  loadAdditionalInfo,
  loadGeneratedJsonOutput,
  saveAISettings,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";

describe("AI browser storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("returns defaults when settings are absent or malformed", () => {
    expect(loadAISettings()).toEqual(getDefaultAISettings());
    localStorage.setItem("mg30_ai_settings", "{");
    expect(loadAISettings()).toEqual(getDefaultAISettings());
  });

  it("normalizes saved settings and loads valid saved values", () => {
    const saved = saveAISettings({
      provider: "ollama",
      geminiApiKey: "  secret  ",
      geminiModel: "  ",
      ollamaModel: " local-model ",
    });

    expect(saved).toEqual({
      provider: "ollama",
      geminiApiKey: "secret",
      geminiModel: "gemini-2.5-flash",
      ollamaModel: "local-model",
    });
    expect(loadAISettings()).toEqual(saved);
  });

  it("persists additional info and generated JSON independently", () => {
    saveAdditionalInfo("tone notes");
    saveGeneratedJsonOutput('{"amp":{}}');

    expect(loadAdditionalInfo()).toBe("tone notes");
    expect(loadGeneratedJsonOutput()).toBe('{"amp":{}}');
  });
});
