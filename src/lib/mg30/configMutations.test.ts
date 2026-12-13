import { describe, expect, it } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  applyBypassToggleToConfig,
  applyBlockModelChangeToConfig,
  applyBlockParamChangeToConfig,
  applyChainReorderToConfig,
  applyIrMicChangeToConfig,
  applySwapToggleToConfig,
  DEFAULT_MG30_CHAIN,
  resolveReorderMode,
} from "$lib/mg30/configMutations";

describe("MG-30 config mutations", () => {
  it("enables a swap without losing either block's existing fields", () => {
    const config = structuredClone(DEFAULT_MG30_CONFIG);
    const next = applySwapToggleToConfig(config, "compressor", true);

    expect(next?.compressor).toEqual({ ...config.compressor, isSwap: true });
    expect(next?.efx).toEqual({ ...config.efx, isSwap: false });
    expect(next?.reorderMode).toBe("stable");
    expect(config.compressor?.isSwap).toBe(false);
  });

  it("rejects swap toggles for blocks that cannot be swapped", () => {
    expect(applySwapToggleToConfig(DEFAULT_MG30_CONFIG, "amp", true)).toBeNull();
  });

  it("reorders a chain and selects stable mode", () => {
    const next = applyChainReorderToConfig(DEFAULT_MG30_CONFIG, "reverb", "noiseGate");

    expect(next?.chainOrder).toEqual(["reverb", ...DEFAULT_MG30_CHAIN.slice(0, -1)]);
    expect(next?.reorderMode).toBe("stable");
  });

  it("returns null for no-op or unavailable chain reorders", () => {
    expect(applyChainReorderToConfig(DEFAULT_MG30_CONFIG, "amp", "amp")).toBeNull();
    expect(
      applyChainReorderToConfig({ ...DEFAULT_MG30_CONFIG, chainOrder: ["amp"] }, "reverb", "amp"),
    ).toBeNull();
  });

  it("rebuilds model parameters while retaining the swap flag", () => {
    const config = structuredClone(DEFAULT_MG30_CONFIG);
    config.compressor = { isSwap: true, name: "roseComp", parameter: { level: 8 } };

    const next = applyBlockModelChangeToConfig(config, "compressor", "kComp", "compressor");

    expect(next.compressor).toEqual({
      isSwap: true,
      name: "kComp",
      parameter: { sustain: 50, level: 50, clipping: 50 },
    });
    expect(config.compressor?.parameter).toEqual({ level: 8 });
  });

  it("preserves IR mic settings for mic-enabled cabinets and clears them otherwise", () => {
    const config = structuredClone(DEFAULT_MG30_CONFIG);
    config.ir = {
      cabinetName: "ampSv410",
      cabinetParameter: { levelIr: -2 },
      micConfig: { irMicType: "u87", irMicPosition: "edge" },
    };

    const withMic = applyBlockModelChangeToConfig(config, "ir", "jz120", "ir");
    expect(withMic.ir).toEqual({
      cabinetName: "jz120",
      cabinetParameter: { levelIr: -2 },
      micConfig: { irMicType: "u87", irMicPosition: "edge" },
    });

    const withoutMic = applyBlockModelChangeToConfig(withMic, "ir", "ampSv410", "ir");
    expect(withoutMic.ir?.micConfig).toEqual({});
  });

  it("ignores mic edits for cabinets without mic controls and updates valid IR parameters", () => {
    const config = structuredClone(DEFAULT_MG30_CONFIG);
    config.ir = { cabinetName: "ampSv410" };
    expect(applyIrMicChangeToConfig(config, "irMicType", "u87")).toBeNull();

    const changed = applyBlockParamChangeToConfig(config, "ir", "lowCut", 120);
    expect(changed?.ir?.cabinetParameter?.lowCut).toBe(120);
    expect(config.ir?.cabinetParameter).toBeUndefined();
  });

  it("uses fast mode only for the default chain without swaps", () => {
    expect(resolveReorderMode(DEFAULT_MG30_CONFIG)).toBe("fast");
    expect(
      resolveReorderMode({
        ...DEFAULT_MG30_CONFIG,
        compressor: { ...DEFAULT_MG30_CONFIG.compressor, isSwap: true },
      }),
    ).toBe("stable");
  });
  it("toggles bypass without dropping the model or its values", () => {
    const config = { amp: { name: "starlift", parameter: { bass: 40 } } };

    const bypassed = applyBypassToggleToConfig(config, "amp", true);

    expect(bypassed?.amp).toEqual({
      name: "starlift",
      parameter: { bass: 40 },
      bypass: true,
    });
  });
  it("clears a bypass flag when a model is chosen", () => {
    const config = { efx: { name: "phaser", bypass: true, parameter: { rate: 40 } } };

    const next = applyBlockModelChangeToConfig(config, "efx", "phaser", "efx");

    expect(next.efx).not.toHaveProperty("bypass");
    expect(next.efx?.name).toBe("phaser");
  });
});
