import type { MG30FullConfig } from "$lib/mg30/types/mg30";

/**
 * A patch document may still carry `additionalInfo` (and `presetName`) inside
 * the JSON itself, as the AI brief originally asked for. The patch definition
 * must stay pure — those fields belong to the preset, not the tone — so loading
 * a document pulls them out and hands them to the notes.
 */
export interface PatchDocumentParts {
  json: string;
  notes: string;
  presetName: string;
}

const NOTE_FIELDS = ["additionalInfo"] as const;

/** Removes `additionalInfo` from a config object, returning its text. */
export function stripAdditionalInfo(config: MG30FullConfig): {
  config: MG30FullConfig;
  notes: string;
} {
  // JSON round-trip, not structuredClone: these configs may be Svelte proxies.
  const copy = JSON.parse(JSON.stringify(config)) as MG30FullConfig & Record<string, unknown>;
  let notes = "";

  for (const field of NOTE_FIELDS) {
    const value = copy[field];
    if (typeof value === "string" && value.trim()) {
      notes = value;
    }
    delete copy[field];
  }

  return { config: copy as MG30FullConfig, notes };
}

/**
 * Splits a patch document into its definition and the fields that belong beside
 * it. Unparseable text is returned unchanged so the editor can report the error.
 */
export function splitPatchDocument(text: string, indent = 4): PatchDocumentParts {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { json: text, notes: "", presetName: "" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { json: text, notes: "", presetName: "" };
  }

  const record = parsed as Record<string, unknown>;
  const { config, notes } = stripAdditionalInfo(record as MG30FullConfig);
  const presetName = typeof record.presetName === "string" ? record.presetName : "";
  const cleaned = config as Record<string, unknown>;
  delete cleaned.presetName;

  return { json: JSON.stringify(cleaned, null, indent), notes, presetName };
}
