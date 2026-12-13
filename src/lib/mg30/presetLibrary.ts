import { invoke } from "@tauri-apps/api/core";
import type { MG30FullConfig } from "./types/mg30";
import { getMG30ValidationIssues, isMG30FullConfigLike } from "./mg30JsonValidation";

export interface SavedPreset {
  id: string;
  name: string;
  config: MG30FullConfig;
  additionalInfo?: string;
  updatedAt: number;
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
  additionalInfo?: string,
  targetId?: string,
): SavedPreset[] {
  const cleanName = normalisePresetName(name);
  const existing = targetId
    ? presets.find((preset) => preset.id === targetId)
    : findPresetByName(presets, cleanName);

  const entry: SavedPreset = {
    id: existing?.id ?? crypto.randomUUID(),
    name: cleanName,
    config,
    additionalInfo: additionalInfo?.trim() || existing?.additionalInfo,
    updatedAt: Date.now(),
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
