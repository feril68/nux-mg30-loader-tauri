import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { JsonPresetController } from "$lib/mg30/jsonPresetController.svelte";
import type { SavedPreset } from "$lib/mg30/presetLibrary";

const mocks = vi.hoisted(() => ({
  store: {
    activePresetName: "Current",
    isConnected: false,
    liveCCEnabled: false,
    status: "",
    setActivePreset: vi.fn(),
    loadPresetToDevice: vi.fn(),
  },
  loadSavedPresets: vi.fn(),
  savePresetToLibrary: vi.fn(),
  deletePresetFromLibrary: vi.fn(),
  exportPresetAsJsonFile: vi.fn(),
  parseImportedPresetFile: vi.fn(),
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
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

describe("JSON preset controller", () => {
  beforeEach(() => {
    mocks.store.activePresetName = "Current";
    mocks.store.isConnected = false;
    mocks.store.liveCCEnabled = false;
    mocks.store.status = "";
    mocks.store.setActivePreset.mockClear();
    mocks.store.loadPresetToDevice.mockReset();
    mocks.store.loadPresetToDevice.mockResolvedValue(true);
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

  it("loads saved presets and initializes the active preset name", () => {
    const controller = new JsonPresetController();
    controller.mount();

    expect(controller.presetNameInput).toBe("Current");
    expect(controller.savedPresets).toEqual([savedPreset]);
  });

  it("selects a preset without previewing or loading it automatically", () => {
    const controller = new JsonPresetController();
    controller.mount();

    controller.selectPreset(savedPreset.id);

    expect(controller.presetNameInput).toBe("Current");
    expect(controller.selectedPresetId).toBe(savedPreset.id);
    expect(mocks.store.setActivePreset).not.toHaveBeenCalled();
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();
  });

  it("previews the selected preset without enabling live CC", () => {
    const controller = new JsonPresetController();
    controller.mount();
    const setBaseline = vi.fn();

    controller.selectPreset(savedPreset.id);
    controller.previewSelectedPreset(setBaseline);

    expect(setBaseline).toHaveBeenCalledWith(
      JSON.stringify(savedPreset.config, null, 4),
    );
    expect(mocks.store.setActivePreset).toHaveBeenCalledWith(
      savedPreset.config,
      savedPreset.name,
    );
    expect(mocks.store.liveCCEnabled).toBe(false);
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();
    expect(mocks.store.status).toContain("Previewing");
  });

  it("only loads the selected preset after an explicit load action", async () => {
    const controller = new JsonPresetController();
    controller.mount();
    const setBaseline = vi.fn();
    mocks.store.isConnected = true;
    controller.selectPreset(savedPreset.id);

    await controller.loadSelectedPreset(setBaseline);

    expect(setBaseline).toHaveBeenCalledWith(
      JSON.stringify(savedPreset.config, null, 4),
    );
    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(
      savedPreset.config,
      savedPreset.name,
      { completionDelayMs: 1500 },
    );

    controller.selectPreset("");
    expect(controller.presetNameInput).toBe("Saved preset");
    expect(controller.selectedPresetId).toBe("");
  });

  it("saves valid configs without changing the active preset selection", () => {
    const controller = new JsonPresetController();
    mocks.savePresetToLibrary.mockReturnValue([
      { ...savedPreset, name: "My patch" },
    ]);
    controller.presetNameInput = "  My patch  ";
    const setBaseline = vi.fn();

    controller.saveCurrentPreset(DEFAULT_MG30_CONFIG, false, setBaseline);

    expect(mocks.savePresetToLibrary).toHaveBeenCalledWith(
      "My patch",
      DEFAULT_MG30_CONFIG,
    );
    expect(controller.selectedPresetId).toBe("");
    expect(setBaseline).toHaveBeenCalledWith(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 4),
    );
    expect(mocks.store.status).toBe('✅ Saved "My patch"');

    controller.saveCurrentPreset(null, true, setBaseline);
    expect(mocks.store.status).toContain("Fix JSON errors");
  });

  it("refuses to overwrite another saved preset by name", () => {
    const controller = new JsonPresetController();
    controller.mount();
    controller.selectedPresetId = "";
    controller.presetNameInput = "  saved PRESET  ";
    const setBaseline = vi.fn();

    controller.saveCurrentPreset(DEFAULT_MG30_CONFIG, false, setBaseline);

    expect(mocks.savePresetToLibrary).not.toHaveBeenCalled();
    expect(setBaseline).not.toHaveBeenCalled();
    expect(mocks.store.status).toContain("already exists");

    // The selected preset itself may still be updated by name.
    controller.selectedPresetId = savedPreset.id;
    controller.saveCurrentPreset(DEFAULT_MG30_CONFIG, false, setBaseline);

    expect(mocks.savePresetToLibrary).toHaveBeenCalledWith(
      "saved PRESET",
      DEFAULT_MG30_CONFIG,
    );
  });

  it("deletes the selected preset and exports valid JSON", async () => {
    const controller = new JsonPresetController();
    controller.selectedPresetId = savedPreset.id;
    controller.deleteSelectedPreset();

    expect(mocks.deletePresetFromLibrary).toHaveBeenCalledWith(savedPreset.id);
    expect(controller.selectedPresetId).toBe("");

    await controller.exportJson(DEFAULT_MG30_CONFIG, false);
    expect(mocks.exportPresetAsJsonFile).toHaveBeenCalledWith(
      "Current",
      DEFAULT_MG30_CONFIG,
    );
    expect(mocks.store.status).toContain("preset.json");
  });

  it("imports preset data and reports import failures", async () => {
    const controller = new JsonPresetController();
    const setBaseline = vi.fn();
    const file = new File(["{}"], "preset.json");

    await controller.importFile(file, setBaseline);
    expect(controller.presetNameInput).toBe("Imported");
    expect(setBaseline).toHaveBeenCalledWith(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 4),
    );
    expect(mocks.store.status).toBe('✅ Imported "Imported" for preview');

    mocks.parseImportedPresetFile.mockRejectedValueOnce(
      new Error("invalid file"),
    );
    await controller.importFile(file, setBaseline);
    expect(mocks.store.status).toContain("invalid file");
  });
});
