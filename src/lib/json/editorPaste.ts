import {
  extractJsonAndNotesFromPaste,
  formatPastedJsonIf,
  type ExtractedPastePayload,
} from "$lib/json/paste";

export type JsonEditorPasteResult =
  | { kind: "extracted"; payload: ExtractedPastePayload }
  | { kind: "formatted"; json: string }
  | { kind: "unhandled" };

export function resolveJsonEditorPaste(
  pastedText: string,
  shouldFormat: (parsed: unknown) => boolean,
): JsonEditorPasteResult {
  const extracted = extractJsonAndNotesFromPaste(pastedText, shouldFormat);
  if (extracted) {
    return { kind: "extracted", payload: extracted };
  }

  const formatted = formatPastedJsonIf(pastedText, shouldFormat);
  return formatted
    ? { kind: "formatted", json: formatted }
    : { kind: "unhandled" };
}
