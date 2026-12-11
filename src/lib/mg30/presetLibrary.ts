import { invoke } from "@tauri-apps/api/core";
import type { MG30FullConfig } from "./types/mg30";
import {
  getMG30ValidationIssues,
  isMG30FullConfigLike,
} from "./mg30JsonValidation";

export interface SavedPreset {
  id: string;
  name: string;
  config: MG30FullConfig;
  additionalInfo?: string;
  updatedAt: number;
}

const PRESET_LIBRARY_KEY = "mg30_saved_presets_v1";

function canUseStorage(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

export function loadSavedPresets(): SavedPreset[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(PRESET_LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistPresets(presets: SavedPreset[]): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(PRESET_LIBRARY_KEY, JSON.stringify(presets));
}

export function savePresetToLibrary(
  name: string,
  config: MG30FullConfig,
  additionalInfo?: string,
): SavedPreset[] {
  const cleanName = name.trim() || "Untitled Preset";
  const existing = loadSavedPresets();
  const matchIndex = existing.findIndex(
    (p) => p.name.toLowerCase() === cleanName.toLowerCase(),
  );

  const entry: SavedPreset = {
    id: matchIndex >= 0 ? existing[matchIndex].id : crypto.randomUUID(),
    name: cleanName,
    config,
    additionalInfo:
      additionalInfo?.trim() || existing[matchIndex]?.additionalInfo,
    updatedAt: Date.now(),
  };

  if (matchIndex >= 0) {
    existing[matchIndex] = entry;
  } else {
    existing.unshift(entry);
  }

  persistPresets(existing);
  return existing;
}

export function deletePresetFromLibrary(id: string): SavedPreset[] {
  const updated = loadSavedPresets().filter((p) => p.id !== id);
  persistPresets(updated);
  return updated;
}

export async function exportPresetAsJsonFile(
  name: string,
  config: MG30FullConfig,
): Promise<string> {
  const safeFileName = (name.trim() || "mg30-preset")
    .replace(/[^a-z0-9-_]+/gi, "_")
    .toLowerCase();

  return await invoke<string>("save_preset_file", {
    filename: `${safeFileName}.json`,
    content: JSON.stringify(config, null, 2),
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
    throw new Error(
      `Preset has validation issues: ${issues.slice(0, 2).join(", ")}`,
    );
  }
  const rawName =
    typeof (parsed as Record<string, unknown>).presetName === "string"
      ? String((parsed as Record<string, unknown>).presetName)
      : file.name.replace(/\.json$/i, "");

  return { name: rawName, config: parsed };
}
