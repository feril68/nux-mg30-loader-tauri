import { invoke } from "@tauri-apps/api/core";
import type { MG30FullConfig } from "./types/mg30";
import { getMG30ValidationIssues, isMG30FullConfigLike } from "./mg30JsonValidation";

/**
 * The structured part of a preset name. Names follow
 * `Artist - Song - Instrument - Model`, so the library can be searched, sorted
 * and grouped without guessing.
 */
export interface PresetMeta {
  artist: string;
  song: string;
  instrument: string;
  aiModel: string;
}

export const EMPTY_PRESET_META: PresetMeta = {
  artist: "",
  song: "",
  instrument: "",
  aiModel: "",
};

export interface SavedPreset {
  id: string;
  name: string;
  config: MG30FullConfig;
  additionalInfo?: string;
  updatedAt: number;
  /** Parsed from `name`; absent on presets saved by older versions. */
  meta?: PresetMeta;
}

/**
 * Separator between the parts of a preset name. `_` rather than `-` because both
 * artists and model ids contain dashes: `X-Japan_Hide_Say Anything_gemini-2.5-flash`.
 */
const NAME_SEPARATOR = "_";

/**
 * Splits a name into its parts. Names written by older versions used ` - `
 * between the fields, so those are still understood.
 */
function nameParts(name: string): string[] {
  const trimmed = name.trim();
  const separator = trimmed.includes(NAME_SEPARATOR) ? NAME_SEPARATOR : /\s+[-–—]\s+/;
  return trimmed
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Builds `Artist_Song_Instrument_Model`, skipping empty parts. */
export function composePresetName(meta: Partial<PresetMeta>): string {
  const parts = [meta.artist, meta.song, meta.instrument, meta.aiModel]
    .map((part) => (part ?? "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(NAME_SEPARATOR) : DEFAULT_PRESET_NAME;
}

/**
 * Best-effort split of an existing name. Understands the current convention and
 * the older `Artist - Song (Instrument)` titles that the AI loader produced.
 */
export function parsePresetName(name: string): PresetMeta {
  const trimmed = name.trim();
  if (!trimmed) return { ...EMPTY_PRESET_META };

  const parts = nameParts(trimmed);
  const meta = { ...EMPTY_PRESET_META };

  if (parts.length >= 4) {
    meta.artist = parts[0];
    meta.song = parts[1];
    meta.instrument = parts[2];
    meta.aiModel = parts.slice(3).join(NAME_SEPARATOR);
    return meta;
  }

  if (parts.length === 3) {
    meta.artist = parts[0];
    meta.song = parts[1];
    meta.instrument = parts[2];
    return meta;
  }

  if (parts.length === 2) {
    meta.artist = parts[0];
    meta.song = parts[1];
  } else {
    meta.song = parts[0];
  }

  // `Artist - Song (Bass Yamaha TBRX304)` carried the instrument in brackets.
  const bracketed = meta.song.match(/^(.*)\s+\(([^()]+)\)$/);
  if (bracketed) {
    meta.song = bracketed[1].trim();
    if (!meta.instrument) meta.instrument = bracketed[2].trim();
  }

  return meta;
}

/** True when a name already follows `Artist - Song - Instrument - Model`. */
export function followsNameConvention(name: string): boolean {
  const parts = nameParts(name);
  if (parts.length < 4) return false;
  const meta = parsePresetName(name);
  return Boolean(meta.artist && meta.song && meta.instrument && meta.aiModel);
}

/** Everything a search may match: name, structured fields and notes. */
export function presetSearchText(preset: SavedPreset): string {
  const meta = preset.meta ?? parsePresetName(preset.name);
  return [
    preset.name,
    meta.artist,
    meta.song,
    meta.instrument,
    meta.aiModel,
    preset.additionalInfo ?? "",
  ]
    .join(" ")
    .toLowerCase();
}

export interface PresetFilters {
  artist?: string;
  instrument?: string;
  aiModel?: string;
}

function metaOf(preset: SavedPreset): PresetMeta {
  return preset.meta ?? parsePresetName(preset.name);
}

/** Distinct values of a structured field, for the filter controls. */
export function presetFacets(presets: SavedPreset[]): {
  artists: string[];
  instruments: string[];
  models: string[];
} {
  const collect = (pick: (meta: PresetMeta) => string): string[] => {
    const values = presets.map((preset) => pick(metaOf(preset)).trim()).filter(Boolean);
    return [...new Set(values)].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  };

  return {
    artists: collect((meta) => meta.artist),
    instruments: collect((meta) => meta.instrument),
    models: collect((meta) => meta.aiModel),
  };
}

/**
 * Filters presets by a free-text query over name, artist, instrument and model,
 * plus exact matches on the structured fields (`""` or absent means "any").
 */
export function filterPresets(
  presets: SavedPreset[],
  query: string,
  filters: PresetFilters = {},
): SavedPreset[] {
  const needle = query.trim().toLowerCase();
  const terms = needle ? needle.split(/\s+/) : [];
  const wanted = [
    ["artist", filters.artist],
    ["instrument", filters.instrument],
    ["aiModel", filters.aiModel],
  ] as const;

  return presets.filter((preset) => {
    const meta = metaOf(preset);
    for (const [field, value] of wanted) {
      const expected = (value ?? "").trim().toLowerCase();
      if (expected && meta[field].trim().toLowerCase() !== expected) return false;
    }
    if (terms.length === 0) return true;
    const haystack = presetSearchText(preset);
    return terms.every((term) => haystack.includes(term));
  });
}

/**
 * The composed name starts with the artist, so a plain "name" sort would just
 * be an artist sort. Song and artist are offered separately instead.
 */
export type PresetSortMode = "recent" | "song" | "artist";

export const PRESET_SORT_LABELS: Record<PresetSortMode, string> = {
  recent: "Recent",
  song: "Song",
  artist: "Artist",
};

export type PresetGroupMode = "none" | "artist" | "instrument" | "aiModel";

export const PRESET_GROUP_LABELS: Record<PresetGroupMode, string> = {
  none: "No grouping",
  artist: "Artist",
  instrument: "Instrument",
  aiModel: "Model",
};

export interface PresetGroup {
  title: string;
  presets: SavedPreset[];
}

/** Buckets presets by a structured field, alphabetically, with an Unknown bucket. */
export function groupPresets(presets: SavedPreset[], mode: PresetGroupMode): PresetGroup[] {
  if (mode === "none") return [{ title: "", presets }];

  const buckets = new Map<string, SavedPreset[]>();
  for (const preset of presets) {
    const meta = preset.meta ?? parsePresetName(preset.name);
    const title = meta[mode].trim() || "Unknown";
    const bucket = buckets.get(title);
    if (bucket) bucket.push(preset);
    else buckets.set(title, [preset]);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([title, group]) => ({ title, presets: group }));
}

export type SortDirection = "asc" | "desc";

/** The natural starting direction for each sort mode. */
export function defaultSortDirection(mode: PresetSortMode): SortDirection {
  return mode === "recent" ? "desc" : "asc";
}

/** Sorts a copy of the list; `artist` falls back to the name when unknown. */
export function sortPresets(
  presets: SavedPreset[],
  mode: PresetSortMode,
  direction: SortDirection = defaultSortDirection(mode),
): SavedPreset[] {
  const copy = [...presets];
  const byName = (a: SavedPreset, b: SavedPreset) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

  if (mode === "song") {
    copy.sort((a, b) => {
      const songA = metaOf(a).song.toLowerCase();
      const songB = metaOf(b).song.toLowerCase();
      if (songA !== songB) {
        if (!songA) return 1;
        if (!songB) return -1;
        return songA.localeCompare(songB);
      }
      return byName(a, b);
    });
  } else if (mode === "recent") {
    copy.sort((a, b) => a.updatedAt - b.updatedAt);
  } else {
    copy.sort((a, b) => {
      const artistA = metaOf(a).artist.toLowerCase();
      const artistB = metaOf(b).artist.toLowerCase();
      if (artistA !== artistB) {
        if (!artistA) return 1;
        if (!artistB) return -1;
        return artistA.localeCompare(artistB);
      }
      return byName(a, b);
    });
  }

  return direction === "desc" ? copy.reverse() : copy;
}

/** A library bigger than this is far more likely to be a bug than a need. */
export const MAX_LIBRARY_PRESETS = 500;

export const LIBRARY_FORMAT_VERSION = 1;

const DEFAULT_PRESET_NAME = "Untitled Preset";

export function normalisePresetName(name: string): string {
  return name.trim() || DEFAULT_PRESET_NAME;
}

export function findPresetByName(presets: SavedPreset[], name: string): SavedPreset | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  return presets.find((preset) => preset.name.toLowerCase() === needle);
}

/**
 * Adds a preset, or replaces the one that already uses this name (keeping its
 * id so the current selection survives a re-save).
 */
/**
 * Adds a preset, or updates an existing one.
 *
 * `targetId` names the preset to revise, which is what a rename uses: the entry
 * keeps its id (and therefore its selection) and only its name changes. Without
 * a target the name decides, so saving over a name still replaces that preset.
 */
export function upsertPreset(
  presets: SavedPreset[],
  name: string,
  config: MG30FullConfig,
  options: { additionalInfo?: string; targetId?: string; meta?: PresetMeta } = {},
): SavedPreset[] {
  const cleanName = normalisePresetName(name);
  const existing = options.targetId
    ? presets.find((preset) => preset.id === options.targetId)
    : findPresetByName(presets, cleanName);

  const entry: SavedPreset = {
    id: existing?.id ?? crypto.randomUUID(),
    name: cleanName,
    config,
    additionalInfo: options.additionalInfo?.trim() || existing?.additionalInfo,
    updatedAt: Date.now(),
    meta: options.meta ?? parsePresetName(cleanName),
  };

  if (!existing) {
    return [entry, ...presets];
  }
  return presets.map((preset) => (preset.id === existing.id ? entry : preset));
}

export function removePresetById(presets: SavedPreset[], id: string): SavedPreset[] {
  return presets.filter((preset) => preset.id !== id);
}

/** The on-disk/backup document for the whole library. */
export function buildLibraryDocument(presets: SavedPreset[]): string {
  return JSON.stringify(
    {
      version: LIBRARY_FORMAT_VERSION,
      savedAt: Date.now(),
      presets,
    },
    null,
    2,
  );
}

function isPresetMeta(value: unknown): value is PresetMeta {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PresetMeta>;
  return (
    typeof candidate.artist === "string" &&
    typeof candidate.song === "string" &&
    typeof candidate.instrument === "string" &&
    typeof candidate.aiModel === "string"
  );
}

function isSavedPresetLike(value: unknown): value is SavedPreset {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SavedPreset>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    Boolean(candidate.config) &&
    typeof candidate.config === "object"
  );
}

/**
 * Reads a library document. Accepts the wrapped format and the bare array that
 * older versions stored, so existing libraries migrate without help.
 */
export function parseLibraryDocument(text: string): SavedPreset[] {
  const parsed = JSON.parse(text) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { presets?: unknown }).presets)
      ? (parsed as { presets: unknown[] }).presets
      : null;

  if (!list) {
    throw new Error("The file does not contain a preset library.");
  }

  return list.filter(isSavedPresetLike).map((preset) => ({
    ...preset,
    updatedAt: typeof preset.updatedAt === "number" ? preset.updatedAt : 0,
    additionalInfo: typeof preset.additionalInfo === "string" ? preset.additionalInfo : undefined,
    // Presets from older versions have no structured fields: derive them.
    meta: isPresetMeta(preset.meta) ? preset.meta : parsePresetName(preset.name),
  }));
}

export interface LibraryMergeResult {
  presets: SavedPreset[];
  added: number;
  updated: number;
}

/** Restores a backup into the current library without discarding either side. */
export function mergeLibraries(
  current: SavedPreset[],
  incoming: SavedPreset[],
): LibraryMergeResult {
  const byId = new Map(current.map((preset) => [preset.id, preset]));
  let added = 0;
  let updated = 0;

  for (const preset of incoming) {
    const existing = byId.get(preset.id);
    if (existing) {
      // Keep whichever copy of the same preset is newer.
      if (preset.updatedAt > existing.updatedAt) {
        byId.set(preset.id, preset);
        updated += 1;
      }
      continue;
    }
    byId.set(preset.id, preset);
    added += 1;
  }

  return { presets: Array.from(byId.values()), added, updated };
}

function safeFileStem(name: string, fallback: string): string {
  const stem = (name.trim() || fallback).replace(/[^a-z0-9-_]+/gi, "_").toLowerCase();
  return stem || fallback;
}

export async function exportPresetAsJsonFile(
  name: string,
  config: MG30FullConfig,
): Promise<string> {
  return await invoke<string>("save_preset_file", {
    filename: `${safeFileStem(name, "mg30-preset")}.json`,
    content: JSON.stringify(config, null, 2),
  });
}

export async function exportLibraryAsJsonFile(presets: SavedPreset[]): Promise<string> {
  return await invoke<string>("save_preset_file", {
    filename: "mg30-preset-library.json",
    content: buildLibraryDocument(presets),
  });
}

export async function parseImportedPresetFile(file: File): Promise<{
  name: string;
  config: MG30FullConfig;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as unknown;
  if (!isMG30FullConfigLike(parsed)) {
    throw new Error("File is not a valid MG-30 preset JSON structure.");
  }
  const issues = getMG30ValidationIssues(parsed);
  if (issues.length > 0) {
    throw new Error(`Preset has validation issues: ${issues.slice(0, 2).join(", ")}`);
  }
  const rawName =
    typeof (parsed as Record<string, unknown>).presetName === "string"
      ? String((parsed as Record<string, unknown>).presetName)
      : file.name.replace(/\.json$/i, "");

  return { name: rawName, config: parsed };
}

/** Reads a whole-library backup produced by `exportLibraryAsJsonFile`. */
export async function parseLibraryBackupFile(file: File): Promise<SavedPreset[]> {
  const text = await file.text();
  const presets = parseLibraryDocument(text);
  if (presets.length === 0) {
    throw new Error("The backup does not contain any presets.");
  }
  return presets;
}
