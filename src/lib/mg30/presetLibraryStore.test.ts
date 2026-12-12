import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import type { SavedPreset } from "$lib/mg30/presetLibrary";
import { PresetLibraryStore } from "$lib/mg30/presetLibraryStore.svelte";

const mocks = vi.hoisted(() => ({
  loadSavedPresets: vi.fn(),
  savePresetToLibrary: vi.fn(),
  deletePresetFromLibrary: vi.fn(),
  exportPresetAsJsonFile: vi.fn(),
  parseImportedPresetFile: vi.fn(),
}));

vi.mock("$lib/mg30/presetLibrary", () => ({
  loadSavedPresets: mocks.loadSavedPresets,
  savePresetToLibrary: mocks.savePresetToLibrary,
  deletePresetFromLibrary: mocks.deletePresetFromLibrary,
  exportPresetAsJsonFile: mocks.exportPresetAsJsonFile,
  parseImportedPresetFile: mocks.parseImportedPresetFile,
}));

const savedPreset: SavedPreset = {
  id: "saved-1",
  name: "Saved preset",
  config: DEFAULT_MG30_CONFIG,
  updatedAt: 1,
};

describe("preset library store", () => {
  beforeEach(() => {
    mocks.loadSavedPresets.mockReset();
    mocks.loadSavedPresets.mockReturnValue([savedPreset]);
    mocks.savePresetToLibrary.mockReset();
    mocks.savePresetToLibrary.mockReturnValue([savedPreset]);
    mocks.deletePresetFromLibrary.mockReset();
    mocks.deletePresetFromLibrary.mockReturnValue([]);
    mocks.exportPresetAsJsonFile.mockReset();
    mocks.exportPresetAsJsonFile.mockResolvedValue("preset.json");
    mocks.parseImportedPresetFile.mockReset();
    mocks.parseImportedPresetFile.mockResolvedValue({
      name: "Imported",
      config: DEFAULT_MG30_CONFIG,
    });
  });

  it("mounts the saved library and resolves the default selection", () => {
    const library = new PresetLibraryStore();
    library.mount();

    expect(library.savedPresets).toEqual([savedPreset]);
    expect(library.selection).toMatchObject({
      id: "",
      config: DEFAULT_MG30_CONFIG,
    });

    library.selectPreset(savedPreset.id);
    expect(library.selection).toMatchObject({
      id: savedPreset.id,
      name: "Saved preset",
    });

    library.selectPreset("missing");
    expect(library.selection).toBeNull();
  });

  it("saves under the name field and reports the saved name", () => {
    const library = new PresetLibraryStore();
    library.mount();
    library.presetNameInput = "  My patch  ";

    const result = library.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "My patch" });
    expect(library.presetNameInput).toBe("My patch");
    expect(mocks.savePresetToLibrary).toHaveBeenCalledWith("My patch", DEFAULT_MG30_CONFIG);
  });

  it("refuses to overwrite another preset's name", () => {
    const library = new PresetLibraryStore();
    library.mount();
    library.presetNameInput = "  saved PRESET  ";

    const result = library.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({
      ok: false,
      reason: "name-taken",
      existingName: "Saved preset",
    });
    expect(mocks.savePresetToLibrary).not.toHaveBeenCalled();
  });

  it("allows overwriting the preset that is currently selected", () => {
    const library = new PresetLibraryStore();
    library.mount();
    library.selectPreset(savedPreset.id);
    library.presetNameInput = "Saved preset";

    const result = library.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "Saved preset" });
    expect(mocks.savePresetToLibrary).toHaveBeenCalled();
  });

  it("deletes a preset and clears the selection it owned", () => {
    const library = new PresetLibraryStore();
    library.mount();
    library.selectPreset(savedPreset.id);

    library.deletePreset(savedPreset.id);

    expect(mocks.deletePresetFromLibrary).toHaveBeenCalledWith(savedPreset.id);
    expect(library.selectedPresetId).toBe("");
    expect(library.savedPresets).toEqual([]);
  });

  it("adopts an imported preset and selects it for preview", () => {
    const library = new PresetLibraryStore();
    library.mount();
    mocks.savePresetToLibrary.mockReturnValue([
      { ...savedPreset, id: "imported-1", name: "Imported" },
    ]);

    library.adoptImportedPreset("Imported", DEFAULT_MG30_CONFIG);

    expect(library.presetNameInput).toBe("Imported");
    expect(library.selectedPresetId).toBe("imported-1");
  });

  it("delegates export to the preset file writer", async () => {
    const library = new PresetLibraryStore();
    library.presetNameInput = "Exported";

    await expect(library.exportPreset(DEFAULT_MG30_CONFIG)).resolves.toBe("preset.json");
    expect(mocks.exportPresetAsJsonFile).toHaveBeenCalledWith("Exported", DEFAULT_MG30_CONFIG);
  });
});
