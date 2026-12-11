import { describe, expect, it } from "vitest";
import {
  extractJsonAndNotesFromPaste,
  formatPastedJsonIf,
} from "$lib/json/paste";
import { resolveJsonEditorPaste } from "$lib/json/editorPaste";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { isMG30FullConfigLike } from "$lib/mg30/mg30JsonValidation";

describe("JSON paste handling", () => {
  it("formats valid JSON from code fences or surrounding chat text", () => {
    const pasted = `Here is the patch:\n\`\`\`json\n${JSON.stringify(DEFAULT_MG30_CONFIG)}\n\`\`\``;
    const result = formatPastedJsonIf(pasted, isMG30FullConfigLike);

    expect(result).not.toBeNull();
    expect(JSON.parse(result!)).toEqual(DEFAULT_MG30_CONFIG);
  });

  it("extracts a preset name and notes from a fenced response", () => {
    const pasted = `Tone notes\n\`\`\`json\n${JSON.stringify({
      ...DEFAULT_MG30_CONFIG,
      presetName: "  Live patch  ",
      additionalInfo: "AI notes",
    })}\n\`\`\`\nMore notes`;

    expect(
      extractJsonAndNotesFromPaste(pasted, isMG30FullConfigLike),
    ).toMatchObject({
      presetName: "Live patch",
      notes: "Tone notes\n\nMore notes\n\nAI notes",
      formattedJson: expect.any(String),
    });
  });

  it("distinguishes extracted, formatted, and unhandled editor paste", () => {
    const fenced = resolveJsonEditorPaste(
      `\`\`\`json\n${JSON.stringify(DEFAULT_MG30_CONFIG)}\n\`\`\``,
      isMG30FullConfigLike,
    );
    const raw = resolveJsonEditorPaste(
      JSON.stringify(DEFAULT_MG30_CONFIG),
      isMG30FullConfigLike,
    );
    const invalid = resolveJsonEditorPaste("not JSON", isMG30FullConfigLike);

    expect(fenced.kind).toBe("extracted");
    expect(raw.kind).toBe("formatted");
    expect(invalid.kind).toBe("unhandled");
  });

  it("does not format parsed JSON that fails the supplied validator", () => {
    expect(
      formatPastedJsonIf('{"amp":{}}', isMG30FullConfigLike),
    ).toBeNull();
  });
});
