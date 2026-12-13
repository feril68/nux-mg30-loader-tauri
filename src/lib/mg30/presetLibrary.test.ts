// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  buildLibraryDocument,
  exportPresetAsJsonFile,
  findPresetByName,
  mergeLibraries,
  normalisePresetName,
  parseImportedPresetFile,
  parseLibraryBackupFile,
  parseLibraryDocument,
  removePresetById,
  upsertPreset,
  type SavedPreset,
} from "$lib/mg30/presetLibrary";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function preset(name: string, overrides: Partial<SavedPreset> = {}): SavedPreset {
  return {
    id: `id-${name.toLowerCase()}`,
    name,
    config: DEFAULT_MG30_CONFIG,
    updatedAt: 1,
    ...overrides,
  };
}

describe("preset library domain", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalises empty names", () => {
    expect(normalisePresetName("  ")).toBe("Untitled Preset");
    expect(normalisePresetName("  My patch ")).toBe("My patch");
  });

  it("upserts case-insensitively while keeping the id and notes", () => {
    const first = upsertPreset([], "My Patch", DEFAULT_MG30_CONFIG, "notes");
    const updated = upsertPreset(first, "my patch", {
      ...DEFAULT_MG30_CONFIG,
      reorderMode: "stable",
    });

    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(first[0].id);
    expect(updated[0].name).toBe("my patch");
    expect(updated[0].additionalInfo).toBe("notes");
    expect(updated[0].config.reorderMode).toBe("stable");
  });

  it("removes only the matching preset", () => {
    const presets = [preset("One"), preset("Two")];

    expect(removePresetById(presets, "id-one").map(({ name }) => name)).toEqual(["Two"]);
  });

  it("finds by name ignoring case and surrounding spaces", () => {
    const presets = [preset("Saved preset")];

    expect(findPresetByName(presets, "  saved PRESET ")?.id).toBe("id-saved preset");
    expect(findPresetByName(presets, "  ")).toBeUndefined();
  });

  it("round-trips a library document", () => {
    const presets = [preset("One"), preset("Two")];

    const parsed = parseLibraryDocument(buildLibraryDocument(presets));

    expect(parsed.map(({ name }) => name)).toEqual(["One", "Two"]);
    expect(JSON.parse(buildLibraryDocument(presets))).toMatchObject({ version: 1 });
  });

  it("reads the bare array that older versions stored", () => {
    const parsed = parseLibraryDocument(JSON.stringify([preset("Legacy")]));

    expect(parsed).toHaveLength(1);
    expect(parsed[0].updatedAt).toBe(1);
  });

  it("drops entries that cannot be presets and rejects other documents", () => {
    expect(
      parseLibraryDocument(JSON.stringify([preset("Good"), null, 42, { id: "x" }])),
    ).toHaveLength(1);
    expect(() => parseLibraryDocument(JSON.stringify({ version: 1 }))).toThrow(
      "does not contain a preset library",
    );
    expect(() => parseLibraryDocument("{oops")).toThrow();
  });

  it("merges a backup, adding new presets and taking the newer copy", () => {
    const current = [preset("Keep"), preset("Older", { updatedAt: 5 })];
    const incoming = [
      preset("Older", { updatedAt: 9, config: { ...DEFAULT_MG30_CONFIG, reorderMode: "stable" } }),
      preset("Stale", { updatedAt: 1 }),
      preset("New"),
    ];

    const merged = mergeLibraries(current, incoming);

    expect(merged.added).toBe(2);
    expect(merged.updated).toBe(1);
    expect(merged.presets.find(({ name }) => name === "Older")?.config.reorderMode).toBe("stable");
    expect(merged.presets.map(({ name }) => name).sort()).toEqual([
      "Keep",
      "New",
      "Older",
      "Stale",
    ]);
  });

  it("validates an imported config and uses its preset metadata for the name", async () => {
    const file = new File(
      [JSON.stringify({ ...DEFAULT_MG30_CONFIG, presetName: "Imported" })],
      "fallback-name.json",
    );

    await expect(parseImportedPresetFile(file)).resolves.toEqual({
      name: "Imported",
      config: expect.objectContaining({ amp: DEFAULT_MG30_CONFIG.amp }),
    });
    await expect(parseImportedPresetFile(new File(["{}"], "invalid.json"))).rejects.toThrow(
      "not a valid MG-30 preset",
    );
  });

  it("reads a whole-library backup file and rejects empty ones", async () => {
    const backup = new File([buildLibraryDocument([preset("Backed up")])], "library.json");

    await expect(parseLibraryBackupFile(backup)).resolves.toHaveLength(1);
    await expect(
      parseLibraryBackupFile(new File([JSON.stringify({ presets: [] })], "empty.json")),
    ).rejects.toThrow("does not contain any presets");
  });

  it("exports a sanitized filename and serialized config through Tauri", async () => {
    vi.mocked(invoke).mockResolvedValueOnce("C:/presets/my_patch.json");

    await expect(exportPresetAsJsonFile("My Patch!", DEFAULT_MG30_CONFIG)).resolves.toBe(
      "C:/presets/my_patch.json",
    );
    expect(invoke).toHaveBeenCalledWith(
      "save_preset_file",
      expect.objectContaining({
        filename: "my_patch_.json",
        content: JSON.stringify(DEFAULT_MG30_CONFIG, null, 2),
      }),
    );
  });
  it("revises a named preset in place, keeping its id across a rename", () => {
    const presets = [preset("Original")];

    const renamed = upsertPreset(presets, "Renamed", DEFAULT_MG30_CONFIG, undefined, "id-original");

    expect(renamed).toHaveLength(1);
    expect(renamed[0].id).toBe("id-original");
    expect(renamed[0].name).toBe("Renamed");
  });
});
