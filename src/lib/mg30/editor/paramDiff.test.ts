import { describe, expect, it } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { findSingleParamChange } from "$lib/mg30/editor/paramDiff";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

function withAmpBass(bass: number): MG30FullConfig {
  return {
    ...DEFAULT_MG30_CONFIG,
    amp: {
      ...DEFAULT_MG30_CONFIG.amp,
      parameter: { ...DEFAULT_MG30_CONFIG.amp?.parameter, bass },
    },
  };
}

describe("param diff", () => {
  it("detects a single knob change", () => {
    expect(findSingleParamChange(DEFAULT_MG30_CONFIG, withAmpBass(70))).toEqual({
      block: "amp",
      param: "bass",
      value: 70,
    });
  });

  it("ignores configs that differ in more than parameters", () => {
    const next = {
      ...withAmpBass(70),
      compressor: { ...DEFAULT_MG30_CONFIG.compressor, name: "kComp" },
    };

    expect(findSingleParamChange(DEFAULT_MG30_CONFIG, next)).toBeNull();
  });

  it("returns null when several knobs moved", () => {
    const next = {
      ...withAmpBass(70),
      eq: { ...DEFAULT_MG30_CONFIG.eq, parameter: { level: 20 } },
    };

    expect(findSingleParamChange(DEFAULT_MG30_CONFIG, next)).toBeNull();
  });

  it("handles IR cabinet parameters", () => {
    const previous: MG30FullConfig = {
      ...DEFAULT_MG30_CONFIG,
      ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 0, lowCut: 20 } },
    };
    const next: MG30FullConfig = {
      ...previous,
      ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 0, lowCut: 90 } },
    };

    expect(findSingleParamChange(previous, next)).toEqual({
      block: "ir",
      param: "lowCut",
      value: 90,
    });
  });
});
