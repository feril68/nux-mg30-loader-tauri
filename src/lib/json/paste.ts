function tryParseJson(
  text: string,
): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function normalizePastedText(text: string): string {
  return text.replace(/^\uFEFF/, "").trim();
}

function unwrapCodeFence(text: string): string {
  const match = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? text;
}

function extractJsonEnvelope(text: string): string {
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }

  const firstBracket = text.indexOf("[");
  const lastBracket = text.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    return text.slice(firstBracket, lastBracket + 1);
  }

  return text;
}

function parsePastedJson(text: string): unknown | null {
  const normalized = normalizePastedText(text);

  const direct = tryParseJson(normalized);
  if (direct.ok) return direct.value;

  const unwrapped = unwrapCodeFence(normalized);
  const unwrappedParsed = tryParseJson(unwrapped);
  if (unwrappedParsed.ok) return unwrappedParsed.value;

  const extracted = extractJsonEnvelope(unwrapped);
  const extractedParsed = tryParseJson(extracted);
  if (extractedParsed.ok) return extractedParsed.value;

  return null;
}

export function formatPastedJsonIf(
  pastedText: string,
  shouldFormat: (parsed: unknown) => boolean,
): string | null {
  const parsed = parsePastedJson(pastedText);
  if (parsed === null) return null;
  if (!shouldFormat(parsed)) return null;
  return JSON.stringify(parsed, null, 4);
}

export type ExtractedPastePayload = {
  rawJson: string;
  formattedJson: string | null;
  presetName?: string;
  notes?: string;
};

export function stripPresetMetadata(input: Record<string, unknown>): {
  cleaned: Record<string, unknown>;
  presetName?: string;
  additionalInfo?: string;
} {
  const cleaned = { ...input };
  const rawName =
    typeof cleaned.presetName === "string" ? cleaned.presetName.trim() : "";
  const rawInfo =
    typeof cleaned.additionalInfo === "string"
      ? cleaned.additionalInfo.trim()
      : "";

  delete cleaned.presetName;
  delete cleaned.additionalInfo;

  return {
    cleaned,
    presetName: rawName || undefined,
    additionalInfo: rawInfo || undefined,
  };
}

export function extractJsonAndNotesFromPaste(
  pastedText: string,
  shouldFormat: (parsed: unknown) => boolean,
): ExtractedPastePayload | null {
  const trimmed = pastedText.trim();
  if (!trimmed) return null;

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    const rawJson = fenceMatch[1].trim();
    const surroundingNotes = trimmed.replace(fenceMatch[0], "").trim();

    try {
      const parsedObj = JSON.parse(rawJson) as Record<string, unknown>;
      const { cleaned, presetName, additionalInfo } =
        stripPresetMetadata(parsedObj);
      const notes = [surroundingNotes, additionalInfo]
        .filter(Boolean)
        .join("\n\n");

      return {
        rawJson,
        formattedJson: shouldFormat(cleaned)
          ? JSON.stringify(cleaned, null, 4)
          : JSON.stringify(cleaned, null, 4),
        presetName,
        notes: notes || undefined,
      };
    } catch {
      return {
        rawJson,
        formattedJson: null,
        notes: surroundingNotes || undefined,
      };
    }
  }

  return null;
}
