import { describe, expect, it } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  formatValidationIssuesForDisplay,
  getMG30ValidationIssues,
  getMissingMG30TopLevelKeys,
  isMG30FullConfigLike,
  parseCleanMG30Config,
} from "$lib/mg30/mg30JsonValidation";

describe("MG-30 JSON validation", () => {
  it("accepts the default preset", () => {
    expect(isMG30FullConfigLike(DEFAULT_MG30_CONFIG)).toBe(true);
    expect(getMG30ValidationIssues(DEFAULT_MG30_CONFIG)).toEqual([]);
  });

  it("reports missing required keys and malformed blocks", () => {
    expect(getMissingMG30TopLevelKeys(null)).toContain("chainOrder");

    const issues = getMG30ValidationIssues({
      ...DEFAULT_MG30_CONFIG,
      chainOrder: ["amp", 4],
      amp: { name: 7, parameter: { gain: "high" } },
    });

    expect(issues).toContain("chainOrder must contain only strings");
    expect(issues).toContain("amp.name must be a string");
    expect(issues).toContain(
      "amp.parameter must be an object with numeric values",
    );
  });

  it("rejects non-object roots and missing required keys", () => {
    expect(isMG30FullConfigLike([])).toBe(false);
    expect(getMG30ValidationIssues({ amp: {} })[0]).toContain(
      "missing top-level keys:",
    );
  });

  it("limits the number of validation issues shown", () => {
    expect(formatValidationIssuesForDisplay(["one", "two", "three", "four"])).toBe(
      "one; two; three; and 1 more",
    );
  });

  it("parses clean configs, strips preset metadata, and rejects invalid JSON", () => {
    const serialized = JSON.stringify({
      ...DEFAULT_MG30_CONFIG,
      presetName: "My preset",
      additionalInfo: "Tone notes",
    });

    const parsed = parseCleanMG30Config(serialized);
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty("presetName");
    expect(parsed).not.toHaveProperty("additionalInfo");
    expect(parseCleanMG30Config("{")).toBeNull();
    expect(parseCleanMG30Config("")).toBeNull();
  });
});
