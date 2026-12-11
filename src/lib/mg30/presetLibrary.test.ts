// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  deletePresetFromLibrary,
  exportPresetAsJsonFile,
  loadSavedPresets,
  parseImportedPresetFile,
  savePresetToLibrary,
} from "$lib/mg30/presetLibrary";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("preset library", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("saves and updates a preset case-insensitively without changing its id", () => {
    const first = savePresetToLibrary("My Patch", DEFAULT_MG30_CONFIG, "notes");
    const updated = savePresetToLibrary(
      "my patch",
      { ...DEFAULT_MG30_CONFIG, reorderMode: "stable" },
    );

    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(first[0].id);
    expect(updated[0].name).toBe("my patch");
    expect(updated[0].additionalInfo).toBe("notes");
    expect(loadSavedPresets()).toEqual(updated);
  });

  it("deletes only the matching preset", () => {
    const presets = savePresetToLibrary("One", DEFAULT_MG30_CONFIG);
    savePresetToLibrary("Two", DEFAULT_MG30_CONFIG);

    expect(deletePresetFromLibrary(presets[0].id).map(({ name }) => name)).toEqual([
      "Two",
    ]);
  });

  it("validates imported config and uses preset metadata for its name", async () => {
    const file = new File(
      [
        JSON.stringify({
          ...DEFAULT_MG30_CONFIG,
          presetName: "Imported",
        }),
      ],
      "fallback-name.json",
    );

    await expect(parseImportedPresetFile(file)).resolves.toEqual({
      name: "Imported",
      config: expect.objectContaining({ amp: DEFAULT_MG30_CONFIG.amp }),
    });
    await expect(
      parseImportedPresetFile(new File(["{}"], "invalid.json")),
    ).rejects.toThrow("not a valid MG-30 preset");
  });

  it("exports a sanitized filename and serialized config through Tauri", async () => {
    vi.mocked(invoke).mockResolvedValueOnce("C:/presets/my_patch.json");

    await expect(
      exportPresetAsJsonFile("My Patch!", DEFAULT_MG30_CONFIG),
    ).resolves.toBe("C:/presets/my_patch.json");
    expect(invoke).toHaveBeenCalledWith(
      "save_preset_file",
      expect.objectContaining({
        filename: "my_patch_.json",
        content: JSON.stringify(DEFAULT_MG30_CONFIG, null, 2),
      }),
    );
  });
});
