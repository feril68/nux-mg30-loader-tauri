import { invoke } from "@tauri-apps/api/core";
import {
  type SavedPreset,
  buildLibraryDocument,
  parseLibraryDocument,
} from "$lib/mg30/presetLibrary";

const LEGACY_STORAGE_KEY = "mg30_saved_presets_v1";

export type PresetStorageKind = "native" | "browser";

export interface PresetWriteReport {
  ok: boolean;
  message?: string;
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Durable home for the preset library.
 *
 * The store of record is a JSON file in the app's data directory (`native`).
 * Web storage is kept as a write-through mirror: it is only read when the file
 * does not exist yet (migration) or cannot be read, so a crash or a cleared
 * app-data folder does not take the user's patches with it.
 *
 * Falls back to Web storage when the native bridge is unavailable, which keeps
 * `npm run dev` and the browser tests working.
 */
class PresetRepository {
  presets = $state<SavedPreset[]>([]);
  storageKind = $state<PresetStorageKind>("browser");
  /** Set when the durable copy could not be used, so the UI can say so. */
  loadWarning = $state<string | null>(null);

  private loaded = false;
  private loading: Promise<void> | null = null;

  get isLoaded(): boolean {
    return this.loaded;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loading) {
      this.loading = this.loadOnce().finally(() => {
        this.loading = null;
      });
    }
    await this.loading;
  }

  private async loadOnce(): Promise<void> {
    this.loadWarning = null;

    let nativeText: string | null;
    try {
      nativeText = await invoke<string | null>("preset_library_load");
    } catch {
      // No native bridge (browser dev, tests): Web storage is the store.
      this.storageKind = "browser";
      this.presets = this.readMirror();
      this.loaded = true;
      return;
    }

    this.storageKind = "native";

    if (nativeText !== null) {
      try {
        this.presets = parseLibraryDocument(nativeText);
      } catch (error) {
        // Keep the damaged file untouched; work from the mirror this session.
        this.storageKind = "browser";
        this.loadWarning = `The preset library file could not be read (${describeError(
          error,
        )}). Working from the local copy — export a backup to be safe.`;
        this.presets = this.readMirror();
      }
      this.loaded = true;
      return;
    }

    // First run on the native store: adopt any library from Web storage.
    const migrated = this.readMirror();
    this.presets = migrated;
    this.loaded = true;

    if (migrated.length > 0) {
      const report = await this.writeNative(migrated);
      if (!report.ok) {
        this.loadWarning = `Could not move the preset library to its new location (${report.message}).`;
      }
    }
  }

  private readMirror(): SavedPreset[] {
    if (!canUseStorage()) return [];
    try {
      const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return [];
      return parseLibraryDocument(raw);
    } catch {
      return [];
    }
  }

  private writeMirror(presets: SavedPreset[]): PresetWriteReport {
    if (!canUseStorage()) {
      return { ok: false, message: "This environment has no local storage." };
    }
    try {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(presets));
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: `The local copy could not be written (${describeError(error)}).`,
      };
    }
  }

  private async writeNative(presets: SavedPreset[]): Promise<PresetWriteReport> {
    try {
      await invoke("preset_library_save", { content: buildLibraryDocument(presets) });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describeError(error) };
    }
  }

  /**
   * Replaces the library and writes it to the store of record. The mirror is
   * always updated first, so a failed durable write still leaves a recoverable
   * copy behind.
   */
  async persist(next: SavedPreset[]): Promise<PresetWriteReport> {
    this.presets = next;
    this.loaded = true;

    const mirror = this.writeMirror(next);

    if (this.storageKind === "native") {
      const native = await this.writeNative(next);
      if (native.ok) return { ok: true };
      return {
        ok: false,
        message: mirror.ok
          ? native.message
          : `${native.message} The local copy also failed (${mirror.message}).`,
      };
    }

    return mirror;
  }

  /** Test helper: forget everything that was loaded. */
  reset() {
    this.presets = [];
    this.storageKind = "browser";
    this.loadWarning = null;
    this.loaded = false;
    this.loading = null;
  }
}

export const presetRepository = new PresetRepository();

/** Synchronous read of the loaded library (empty until `ensureLoaded` ran). */
export function loadSavedPresets(): SavedPreset[] {
  return presetRepository.presets;
}
