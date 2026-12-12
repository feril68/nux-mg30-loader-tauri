import { describe, expect, it } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { evaluateEditorJson } from "$lib/mg30/editor/editorJson";

describe("editor JSON evaluation", () => {
  it("accepts a valid MG-30 config", () => {
    const state = evaluateEditorJson(JSON.stringify(DEFAULT_MG30_CONFIG));

    expect(state).toEqual({
      message: null,
      level: null,
      parsedConfig: DEFAULT_MG30_CONFIG,
    });
  });

  it("reports empty input as an error", () => {
    const state = evaluateEditorJson("   ");

    expect(state.level).toBe("error");
    expect(state.parsedConfig).toBeNull();
    expect(state.message).toContain("JSON is empty");
  });

  it("reports invalid JSON as an error", () => {
    const state = evaluateEditorJson("{");

    expect(state.level).toBe("error");
    expect(state.message).toContain("Invalid JSON format");
    expect(state.parsedConfig).toBeNull();
  });

  it("reports valid JSON with an invalid MG-30 shape as a warning", () => {
    const state = evaluateEditorJson(JSON.stringify({ amp: "nope" }));

    expect(state.level).toBe("warning");
    expect(state.message).toContain("MG-30 config has issues");
    expect(state.parsedConfig).toBeNull();
  });
});
