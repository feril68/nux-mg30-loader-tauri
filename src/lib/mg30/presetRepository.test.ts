// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { buildLibraryDocument, type SavedPreset } from "$lib/mg30/presetLibrary";
import { presetRepository } from "$lib/mg30/presetRepository.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const MIRROR_KEY = "mg30_saved_presets_v1";

function preset(name: string): SavedPreset {
  return {
    id: `id-${name.toLowerCase()}`,
    name,
    config: DEFAULT_MG30_CONFIG,
    updatedAt: 1,
  };
}

describe("preset repository", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke).mockReset();
    presetRepository.reset();
  });

  it("loads the library from the native file", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(
      JSON.stringify({ version: 1, presets: [preset("Disk")] }),
    );

    await presetRepository.ensureLoaded();

    expect(invoke).toHaveBeenCalledWith("preset_library_load");
    expect(presetRepository.storageKind).toBe("native");
    expect(presetRepository.presets.map(({ name }) => name)).toEqual(["Disk"]);
    expect(presetRepository.loadWarning).toBeNull();
  });

  it("migrates a library that only exists in web storage", async () => {
    localStorage.setItem(MIRROR_KEY, JSON.stringify([preset("Legacy")]));
    vi.mocked(invoke).mockResolvedValueOnce(null).mockResolvedValueOnce(undefined);

    await presetRepository.ensureLoaded();

    expect(presetRepository.presets.map(({ name }) => name)).toEqual(["Legacy"]);
    expect(invoke).toHaveBeenCalledWith(
      "preset_library_save",
      expect.objectContaining({ content: expect.stringContaining("Legacy") }),
    );
    expect(presetRepository.storageKind).toBe("native");
  });

  it("falls back to web storage when the native bridge is unavailable", async () => {
    localStorage.setItem(MIRROR_KEY, JSON.stringify([preset("Browser")]));
    vi.mocked(invoke).mockRejectedValue(new Error("command not found"));

    await presetRepository.ensureLoaded();

    expect(presetRepository.storageKind).toBe("browser");
    expect(presetRepository.presets.map(({ name }) => name)).toEqual(["Browser"]);
  });

  it("keeps a damaged library file and works from the mirror with a warning", async () => {
    localStorage.setItem(MIRROR_KEY, JSON.stringify([preset("Rescued")]));
    vi.mocked(invoke).mockResolvedValueOnce("{ not json");

    await presetRepository.ensureLoaded();

    expect(presetRepository.storageKind).toBe("browser");
    expect(presetRepository.loadWarning).toContain("could not be read");
    expect(presetRepository.presets.map(({ name }) => name)).toEqual(["Rescued"]);
    expect(invoke).not.toHaveBeenCalledWith("preset_library_save", expect.anything());
  });

  it("only loads once", async () => {
    vi.mocked(invoke).mockResolvedValue(null);

    await presetRepository.ensureLoaded();
    await presetRepository.ensureLoaded();

    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("writes to the native file and mirrors the result", async () => {
    vi.mocked(invoke).mockResolvedValue(null);
    await presetRepository.ensureLoaded();

    const report = await presetRepository.persist([preset("New")]);

    expect(report).toEqual({ ok: true });
    expect(invoke).toHaveBeenLastCalledWith(
      "preset_library_save",
      expect.objectContaining({ content: expect.stringContaining("New") }),
    );
    expect(JSON.parse(localStorage.getItem(MIRROR_KEY) ?? "[]")).toHaveLength(1);
    expect(presetRepository.presets).toHaveLength(1);
  });

  it("reports a native write failure but still keeps the local copy", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(null).mockResolvedValue(undefined);
    await presetRepository.ensureLoaded();
    vi.mocked(invoke).mockRejectedValueOnce(new Error("disk full"));

    const report = await presetRepository.persist([preset("New")]);

    expect(report).toMatchObject({ ok: false });
    expect(report.message).toContain("disk full");
    expect(JSON.parse(localStorage.getItem(MIRROR_KEY) ?? "[]")).toHaveLength(1);
  });

  it("reports a web-storage write failure", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("no bridge"));
    await presetRepository.ensureLoaded();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    try {
      const report = await presetRepository.persist([preset("New")]);

      expect(report.ok).toBe(false);
      expect(report.message).toContain("quota exceeded");
    } finally {
      setItem.mockRestore();
    }
  });

  it("exposes the wrapped document format for the native store", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(buildLibraryDocument([preset("Doc")]));

    await presetRepository.ensureLoaded();

    expect(presetRepository.presets).toHaveLength(1);
  });
});
