import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import type { SavedPreset } from "$lib/mg30/presetLibrary";
import { presetLibrary } from "$lib/mg30/presetLibraryStore.svelte";

const mocks = vi.hoisted(() => {
  const repository = {
    presets: [] as SavedPreset[],
    storageKind: "native" as "native" | "browser",
    loadWarning: null as string | null,
    ensureLoaded: vi.fn(async () => {}),
    persist: vi.fn(async (next: SavedPreset[]): Promise<{ ok: boolean; message?: string }> => {
      repository.presets = next;
      return { ok: true };
    }),
    reset: vi.fn(),
  };
  return { repository, exportLibrary: vi.fn(async () => "C:/exports/library.json") };
});

vi.mock("$lib/mg30/presetRepository.svelte", () => ({
  presetRepository: mocks.repository,
  loadSavedPresets: () => mocks.repository.presets,
}));

vi.mock("$lib/mg30/presetLibrary", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/mg30/presetLibrary")>();
  return { ...actual, exportLibraryAsJsonFile: mocks.exportLibrary };
});

const savedPreset: SavedPreset = {
  id: "saved-1",
  name: "Saved preset",
  config: DEFAULT_MG30_CONFIG,
  updatedAt: 1,
};

describe("preset library store", () => {
  beforeEach(() => {
    mocks.repository.presets = [savedPreset];
    mocks.repository.storageKind = "native";
    mocks.repository.loadWarning = null;
    mocks.repository.ensureLoaded.mockClear();
    mocks.repository.persist.mockClear();
    mocks.repository.persist.mockImplementation(async (next: SavedPreset[]) => {
      mocks.repository.presets = next;
      return { ok: true };
    });
    presetLibrary.reset();
    mocks.repository.presets = [savedPreset];
  });

  it("mounts the shared library and resolves the default selection", async () => {
    await presetLibrary.mount();

    expect(mocks.repository.ensureLoaded).toHaveBeenCalledOnce();
    expect(presetLibrary.savedPresets).toEqual([savedPreset]);
    expect(presetLibrary.selection).toMatchObject({ id: "", config: DEFAULT_MG30_CONFIG });

    presetLibrary.selectPreset(savedPreset.id);
    expect(presetLibrary.selection).toMatchObject({ id: savedPreset.id, name: "Saved preset" });

    presetLibrary.selectPreset("missing");
    expect(presetLibrary.selection).toBeNull();
  });

  it("saves under the name field through the repository", async () => {
    presetLibrary.presetNameInput = "  My patch  ";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "My patch" });
    expect(presetLibrary.presetNameInput).toBe("My patch");
    expect(mocks.repository.persist).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ name: "My patch" })]),
    );
  });

  it("reports a storage warning while keeping the change", async () => {
    mocks.repository.persist.mockResolvedValueOnce({ ok: false, message: "disk full" });

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toMatchObject({ ok: true, warning: "disk full" });
  });

  it("refuses to overwrite another preset's name", async () => {
    presetLibrary.presetNameInput = "  saved PRESET  ";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: false, reason: "name-taken", existingName: "Saved preset" });
    expect(mocks.repository.persist).not.toHaveBeenCalled();
  });

  it("refuses to grow past the library limit", async () => {
    mocks.repository.presets = Array.from({ length: 500 }, (_, index) => ({
      ...savedPreset,
      id: `id-${index}`,
      name: `Preset ${index}`,
    }));
    presetLibrary.presetNameInput = "One more";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: false, reason: "library-full", limit: 500 });
    expect(mocks.repository.persist).not.toHaveBeenCalled();
  });

  it("allows overwriting the preset that is currently selected", async () => {
    presetLibrary.selectPreset(savedPreset.id);
    presetLibrary.presetNameInput = "Saved preset";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "Saved preset" });
    expect(mocks.repository.persist).toHaveBeenCalledOnce();
  });

  it("deletes a preset, clears its selection, and reports the write", async () => {
    presetLibrary.selectPreset(savedPreset.id);

    const report = await presetLibrary.deletePreset(savedPreset.id);

    expect(report).toEqual({ ok: true });
    expect(presetLibrary.selectedPresetId).toBe("");
    expect(mocks.repository.persist).toHaveBeenCalledWith([]);
  });

  it("adopts an imported preset and selects it for preview", async () => {
    const { preset } = await presetLibrary.adoptImportedPreset("Imported", DEFAULT_MG30_CONFIG);

    expect(presetLibrary.presetNameInput).toBe("Imported");
    expect(presetLibrary.selectedPresetId).toBe(preset?.id);
    expect(mocks.repository.persist).toHaveBeenCalledOnce();
  });

  it("merges a backup file into the library", async () => {
    const incoming = [
      { ...savedPreset },
      { ...savedPreset, id: "imported-2", name: "From backup", updatedAt: 2 },
    ];
    const file = new File([JSON.stringify({ version: 1, presets: incoming })], "library.json");

    const result = await presetLibrary.restoreLibrary(file);

    expect(result.added).toBe(1);
    expect(result.updated).toBe(0);
    expect(mocks.repository.persist).toHaveBeenCalledOnce();
  });

  it("backs up the whole library", async () => {
    mocks.exportLibrary.mockClear();

    const result = await presetLibrary.backupLibrary();

    expect(result).toEqual({ path: "C:/exports/library.json", count: 1 });
    expect(mocks.exportLibrary).toHaveBeenCalledWith([savedPreset]);
  });
  it("renames the selected preset instead of creating another one", async () => {
    presetLibrary.selectPreset(savedPreset.id);
    presetLibrary.presetNameInput = "Renamed preset";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "Renamed preset" });
    const written = vi.mocked(mocks.repository.persist).mock.calls.at(-1)?.[0] ?? [];
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ id: savedPreset.id, name: "Renamed preset" });
    expect(presetLibrary.selectedPresetId).toBe(savedPreset.id);
  });

  it("creates a preset and selects it when nothing is selected", async () => {
    presetLibrary.presetNameInput = "Brand new";

    const result = await presetLibrary.savePreset(DEFAULT_MG30_CONFIG);

    expect(result).toEqual({ ok: true, name: "Brand new" });
    const written = vi.mocked(mocks.repository.persist).mock.calls.at(-1)?.[0] ?? [];
    expect(written).toHaveLength(2);
    const created = written.find((preset) => preset.name === "Brand new");
    expect(created).toBeDefined();
    expect(presetLibrary.selectedPresetId).toBe(created?.id);
  });

  it("starts a fresh preset by clearing the selection and the name", () => {
    presetLibrary.selectPreset(savedPreset.id);
    presetLibrary.presetNameInput = "Old name";

    presetLibrary.startNewPreset();

    expect(presetLibrary.selectedPresetId).toBe("");
    expect(presetLibrary.presetNameInput).toBe("");
  });
});
