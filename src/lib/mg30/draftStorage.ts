/**
 * Durable copy of the in-progress editor draft.
 *
 * The JSON editor is the app's primary surface, so leaving the page (or the
 * whole app) must not silently discard unsaved work. The draft keeps the text,
 * the baseline it is compared against for undo/reset, and the preset it came
 * from so the patch bar can stay coherent after a restore.
 */

const EDITOR_DRAFT_KEY = "mg30_editor_draft_v1";

export interface EditorDraft {
  json: string;
  baseline: string;
  presetId: string;
  presetName: string;
  /** Markdown notes kept beside the patch, never inside its JSON. */
  notes?: string;
  savedAt: number;
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadEditorDraft(): EditorDraft | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(EDITOR_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EditorDraft> | null;
    if (!parsed || typeof parsed.json !== "string" || !parsed.json.trim()) {
      return null;
    }
    return {
      json: parsed.json,
      baseline:
        typeof parsed.baseline === "string" && parsed.baseline.trim()
          ? parsed.baseline
          : parsed.json,
      presetId: typeof parsed.presetId === "string" ? parsed.presetId : "",
      presetName: typeof parsed.presetName === "string" ? parsed.presetName : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function saveEditorDraft(draft: Omit<EditorDraft, "savedAt">): boolean {
  if (!canUseStorage()) return false;
  try {
    window.localStorage.setItem(
      EDITOR_DRAFT_KEY,
      JSON.stringify({ ...draft, savedAt: Date.now() }),
    );
    return true;
  } catch {
    return false;
  }
}
