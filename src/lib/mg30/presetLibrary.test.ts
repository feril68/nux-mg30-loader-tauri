// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  buildLibraryDocument,
  composePresetName,
  exportPresetAsJsonFile,
  defaultSortDirection,
  filterPresets,
  followsNameConvention,
  parsePresetName,
  presetFacets,
  sortPresets,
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
    const first = upsertPreset([], "My Patch", DEFAULT_MG30_CONFIG, { additionalInfo: "notes" });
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

    const renamed = upsertPreset(presets, "Renamed", DEFAULT_MG30_CONFIG, {
      targetId: "id-original",
    });

    expect(renamed).toHaveLength(1);
    expect(renamed[0].id).toBe("id-original");
    expect(renamed[0].name).toBe("Renamed");
  });
  it("composes the Artist - Song - Instrument - Model convention", () => {
    expect(
      composePresetName({
        artist: "X-Japan",
        song: "Miscast",
        instrument: "Bass",
        aiModel: "deepseek-flash",
      }),
    ).toBe("X-Japan_Miscast_Bass_deepseek-flash");

    // Missing parts are skipped instead of leaving empty separators.
    expect(composePresetName({ song: "Miscast", aiModel: "gemini" })).toBe("Miscast_gemini");
    expect(composePresetName({})).toBe("Untitled Preset");
  });

  it("parses old and new names back into structured fields", () => {
    expect(parsePresetName("X-Japan_Miscast_Bass_deepseek-flash")).toEqual({
      artist: "X-Japan",
      song: "Miscast",
      instrument: "Bass",
      aiModel: "deepseek-flash",
    });

    // The previous AI title: "Artist - Song (Instrument)".
    expect(parsePresetName("X-Japan Taiji - Miscast (Bass Yamaha TBRX304)")).toEqual({
      artist: "X-Japan Taiji",
      song: "Miscast",
      instrument: "Bass Yamaha TBRX304",
      aiModel: "",
    });

    expect(parsePresetName("Random name")).toEqual({
      artist: "",
      song: "Random name",
      instrument: "",
      aiModel: "",
    });
  });

  it("round-trips a composed name", () => {
    const meta = {
      artist: "Metallica",
      song: "One",
      instrument: "Guitar",
      aiModel: "ollama/mg30-ai",
    };
    expect(parsePresetName(composePresetName(meta))).toEqual(meta);
  });

  it("recognises names that already follow the convention", () => {
    expect(followsNameConvention("A_B_C_D")).toBe(true);
    // A four-part legacy name already has the fields, so it needs no dialog.
    expect(followsNameConvention("A - B - C - D")).toBe(true);
    expect(followsNameConvention("A - B - C")).toBe(false);
    expect(followsNameConvention("Random name")).toBe(false);
  });

  it("filters by name, artist, instrument, model or notes", () => {
    const presets = [
      { ...preset("X-Japan - Miscast - Bass - deepseek-flash"), additionalInfo: "dark chorus" },
      preset("Metallica - One - Guitar - gemini-2.5-flash"),
      preset("Random loose name"),
    ];

    expect(filterPresets(presets, "x-japan")).toHaveLength(1);
    expect(filterPresets(presets, "bass")).toHaveLength(1);
    expect(filterPresets(presets, "gemini")).toHaveLength(1);
    expect(filterPresets(presets, "dark chorus")).toHaveLength(1);
    expect(filterPresets(presets, "japan bass")).toHaveLength(1);
    expect(filterPresets(presets, "")).toHaveLength(3);
    expect(filterPresets(presets, "zzz")).toHaveLength(0);
  });

  it("sorts by recency, song and artist", () => {
    const zedSong = { ...preset("Zed_Zebra_Guitar_m"), updatedAt: 10 };
    const aliceSong = { ...preset("Alice_Apple_Guitar_m"), updatedAt: 20 };

    // Song order ignores the artist that starts the name.
    expect(sortPresets([zedSong, aliceSong], "song").map((p) => p.name)).toEqual([
      "Alice_Apple_Guitar_m",
      "Zed_Zebra_Guitar_m",
    ]);
    expect(sortPresets([zedSong, aliceSong], "artist").map((p) => p.name)).toEqual([
      "Alice_Apple_Guitar_m",
      "Zed_Zebra_Guitar_m",
    ]);
    expect(sortPresets([zedSong, aliceSong], "recent").map((p) => p.name)).toEqual([
      "Alice_Apple_Guitar_m",
      "Zed_Zebra_Guitar_m",
    ]);

    // A song sort must not fall back to the artist-first name.
    const weird = { ...preset("Aaa_Zzz_Guitar_m"), updatedAt: 5 };
    expect(sortPresets([weird, zedSong, aliceSong], "song").map((p) => p.name)).toEqual([
      "Alice_Apple_Guitar_m",
      "Zed_Zebra_Guitar_m",
      "Aaa_Zzz_Guitar_m",
    ]);
  });
  it("applies exact field filters on top of the query", () => {
    const presets = [
      preset("Alpha_First_Guitar_gemini"),
      preset("Alpha_Second_Bass_gemini"),
      preset("Zulu_Third_Bass_deepseek"),
    ];

    expect(filterPresets(presets, "", { artist: "Alpha" })).toHaveLength(2);
    expect(filterPresets(presets, "", { instrument: "Bass" })).toHaveLength(2);
    expect(filterPresets(presets, "", { aiModel: "deepseek" })).toHaveLength(1);
    expect(filterPresets(presets, "second", { artist: "Alpha" })).toHaveLength(1);
    expect(filterPresets(presets, "", { artist: "Nope" })).toHaveLength(0);
    expect(filterPresets(presets, "", { artist: "alpha" })).toHaveLength(2);
  });

  it("lists the facet values used by the filter controls", () => {
    const facets = presetFacets([
      preset("Alpha_First_Guitar_gemini"),
      preset("Alpha_Second_Bass_deepseek"),
      preset("Random loose name"),
    ]);

    expect(facets.artists).toEqual(["Alpha"]);
    expect(facets.instruments).toEqual(["Bass", "Guitar"]);
    expect(facets.models).toEqual(["deepseek", "gemini"]);
  });

  it("sorts in both directions with a sensible default per mode", () => {
    const older = { ...preset("Zed_A_Guitar_m"), updatedAt: 10 };
    const newer = { ...preset("Alice_B_Guitar_m"), updatedAt: 20 };
    const list = [older, newer];

    expect(defaultSortDirection("recent")).toBe("desc");
    expect(defaultSortDirection("song")).toBe("asc");
    expect(sortPresets(list, "recent").map((entry) => entry.name)).toEqual([
      "Alice_B_Guitar_m",
      "Zed_A_Guitar_m",
    ]);
    expect(sortPresets(list, "recent", "asc").map((entry) => entry.name)).toEqual([
      "Zed_A_Guitar_m",
      "Alice_B_Guitar_m",
    ]);
    // Songs are "A" (Zed) and "B" (Alice): descending puts "B" first.
    expect(sortPresets(list, "song", "desc").map((entry) => entry.name)).toEqual([
      "Alice_B_Guitar_m",
      "Zed_A_Guitar_m",
    ]);
  });
});
