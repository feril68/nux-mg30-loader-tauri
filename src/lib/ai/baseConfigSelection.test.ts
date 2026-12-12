// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { resolveBasePresetById, resolveInitialBaseConfig } from "$lib/ai/baseConfigSelection";
import { saveGeneratedJsonOutput } from "$lib/ai/storage";
import { presetRepository } from "$lib/mg30/presetRepository.svelte";
import type { SavedPreset } from "$lib/mg30/presetLibrary";

const mockStore = vi.hoisted(() => ({
  activeConfig: null as object | null,
  activePresetName: "Active preset",
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mockStore }));

const savedPreset: SavedPreset = {
  id: "saved-1",
  name: "Saved preset",
  config: DEFAULT_MG30_CONFIG,
  updatedAt: 1,
};

describe("AI base config selection", () => {
  beforeEach(() => {
    localStorage.clear();
    mockStore.activeConfig = null;
    mockStore.activePresetName = "Active preset";
    presetRepository.reset();
  });

  it("prefers current editor text unless forced to refresh", () => {
    saveGeneratedJsonOutput("stored patch");

    expect(resolveInitialBaseConfig("editor text").baseConfigJson).toBe("editor text");
    expect(resolveInitialBaseConfig("editor text", true).baseConfigJson).toBe("stored patch");
  });

  it("prefers the active preset over stored generated JSON when forced", () => {
    mockStore.activeConfig = DEFAULT_MG30_CONFIG;
    saveGeneratedJsonOutput("stored patch");

    const selection = resolveInitialBaseConfig("", true);
    expect(selection.basePresetLabel).toBe("Active preset");
    expect(JSON.parse(selection.baseConfigJson)).toEqual(DEFAULT_MG30_CONFIG);
  });

  it("falls back to the saved preset when no active or generated config exists", () => {
    presetRepository.presets = [savedPreset];
    const selection = resolveInitialBaseConfig("", true);

    expect(selection.selectedBasePresetId).toBe(savedPreset.id);
    expect(selection.basePresetLabel).toBe("Saved preset");
  });

  it("resolves selected presets and falls back when an id is stale", () => {
    const saved = savedPreset;

    expect(resolveBasePresetById(saved.id, [saved], "", "Current")).toMatchObject({
      basePresetLabel: "Saved preset",
    });
    expect(resolveBasePresetById("missing", [saved], "current-json", "Current")).toEqual({
      baseConfigJson: "current-json",
      basePresetLabel: "Current",
    });
  });
});
