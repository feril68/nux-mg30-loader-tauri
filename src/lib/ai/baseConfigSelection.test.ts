// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  resolveBasePresetById,
  resolveInitialBaseConfig,
} from "$lib/ai/baseConfigSelection";
import { saveGeneratedJsonOutput } from "$lib/ai/storage";
import { savePresetToLibrary } from "$lib/mg30/presetLibrary";

const mockStore = vi.hoisted(() => ({
  activeConfig: null as object | null,
  activePresetName: "Active preset",
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mockStore }));

describe("AI base config selection", () => {
  beforeEach(() => {
    localStorage.clear();
    mockStore.activeConfig = null;
    mockStore.activePresetName = "Active preset";
  });

  it("prefers current editor text unless forced to refresh", () => {
    saveGeneratedJsonOutput("stored patch");

    expect(resolveInitialBaseConfig("editor text").baseConfigJson).toBe(
      "editor text",
    );
    expect(resolveInitialBaseConfig("editor text", true).baseConfigJson).toBe(
      "stored patch",
    );
  });

  it("prefers the active preset over stored generated JSON when forced", () => {
    mockStore.activeConfig = DEFAULT_MG30_CONFIG;
    saveGeneratedJsonOutput("stored patch");

    const selection = resolveInitialBaseConfig("", true);
    expect(selection.basePresetLabel).toBe("Active preset");
    expect(JSON.parse(selection.baseConfigJson)).toEqual(DEFAULT_MG30_CONFIG);
  });

  it("falls back to the saved preset when no active or generated config exists", () => {
    const [saved] = savePresetToLibrary("Saved preset", DEFAULT_MG30_CONFIG);
    const selection = resolveInitialBaseConfig("", true);

    expect(selection.selectedBasePresetId).toBe(saved.id);
    expect(selection.basePresetLabel).toBe("Saved preset");
  });

  it("resolves selected presets and falls back when an id is stale", () => {
    const [saved] = savePresetToLibrary("Saved preset", DEFAULT_MG30_CONFIG);

    expect(
      resolveBasePresetById(saved.id, [saved], "", "Current"),
    ).toMatchObject({ basePresetLabel: "Saved preset" });
    expect(
      resolveBasePresetById("missing", [saved], "current-json", "Current"),
    ).toEqual({ baseConfigJson: "current-json", basePresetLabel: "Current" });
  });
});
