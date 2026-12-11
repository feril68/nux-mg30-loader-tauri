import { describe, expect, it } from "vitest";
import {
  buildDefaultParamsForModel,
  getActiveParamsForConfigBlock,
  getAvailableModelsForBlock,
  getBlockModelName,
  getDefaultKnobValue,
  irCabinetHasMic,
  parseKnobScale,
} from "$lib/mg30/blockHelpers";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

describe("MG-30 block helpers", () => {
  it("resolves block model names and available models", () => {
    expect(getBlockModelName("compressor", { name: "kComp" })).toBe("kComp");
    expect(
      getBlockModelName("ir", { cabinetName: "jz120" }),
    ).toBe("jz120");
    expect(getBlockModelName("amp")).toBe("");
    expect(getAvailableModelsForBlock("compressor")).toContain("kComp");
    expect(getAvailableModelsForBlock("ir")).toContain("jz120");
  });

  it("parses knob ranges and selects expected defaults", () => {
    expect(parseKnobScale("lowCut")).toEqual({ min: 20, max: 1000, step: 1 });
    expect(parseKnobScale("highCut")).toEqual({
      min: 5000,
      max: 20000,
      step: 10,
    });
    expect(parseKnobScale("missingParam")).toEqual({
      min: 0,
      max: 100,
      step: 1,
    });
    expect(getDefaultKnobValue("levelIr")).toBe(0);
    expect(getDefaultKnobValue("lowCut")).toBe(20);
    expect(getDefaultKnobValue("highCut")).toBe(20000);
    expect(getDefaultKnobValue("levelEq")).toBe(0);
    expect(getDefaultKnobValue("boost")).toBe(1);
  });

  it("builds defaults only for the selected model's known parameters", () => {
    expect(buildDefaultParamsForModel("compressor", "kComp", "compressor")).toEqual({
      sustain: 50,
      level: 50,
      clipping: 50,
    });
    expect(buildDefaultParamsForModel("compressor", "unknown", "compressor")).toEqual(
      {},
    );
    expect(buildDefaultParamsForModel("ir", "jz120", "ir")).toEqual({});
  });

  it("uses swap source parameters and current values with defaults for missing values", () => {
    const config: MG30FullConfig = {
      compressor: {
        isSwap: true,
        name: "rcBoost",
        parameter: { gain: 12 },
      },
    };

    expect(getActiveParamsForConfigBlock(config, "compressor")).toEqual({
      modelKey: "rcBoost",
      sourceBlock: "efx",
      params: [
        { key: "gain", value: 12, min: 0, max: 100, step: 1 },
        { key: "volume", value: 50, min: 0, max: 100, step: 1 },
        { key: "bass", value: 50, min: 0, max: 100, step: 1 },
        { key: "treble", value: 50, min: 0, max: 100, step: 1 },
      ],
    });
  });

  it("provides IR parameters and mic capability for a configured cabinet", () => {
    const active = getActiveParamsForConfigBlock(
      { ir: { cabinetName: "jz120", cabinetParameter: { levelIr: -3 } } },
      "ir",
    );

    expect(irCabinetHasMic("jz120")).toBe(true);
    expect(irCabinetHasMic("ampSv410")).toBe(false);
    expect(irCabinetHasMic()).toBe(false);
    expect(active).toEqual({
      modelKey: "jz120",
      sourceBlock: "ir",
      params: [
        { key: "levelIr", value: -3, min: -12, max: 12, step: 1 },
        { key: "lowCut", value: 20, min: 20, max: 1000, step: 1 },
        { key: "highCut", value: 20000, min: 5000, max: 20000, step: 10 },
      ],
    });
  });
});
