import { describe, expect, it } from "vitest";
import {
  BYPASS_SYNC_SYSEX,
  buildChainSysExFromOrder,
  buildChainSysExVariants,
  buildStepwiseChainOrders,
  buildSwapSyncSysEx,
  formatSysExHex,
  resolveChainOrder,
} from "$lib/mg30/core/sysex";
import type { EffectBlock } from "$lib/mg30/types/mg30";

const isKnownBlock = (key: string): key is EffectBlock =>
  [
    "wah",
    "noiseGate",
    "compressor",
    "efx",
    "amp",
    "ir",
    "eq",
    "mod",
    "delay",
    "reverb",
  ].includes(key);

describe("MG-30 SysEx helpers", () => {
  it("resolves explicit order, removes duplicates, and appends missing blocks", () => {
    const resolved = resolveChainOrder(
      { chainOrder: ["amp", "noiseGate", "amp"] },
      isKnownBlock,
    );

    expect(resolved).toEqual([
      "amp",
      "noiseGate",
      "compressor",
      "efx",
      "ir",
      "eq",
      "mod",
      "delay",
      "reverb",
    ]);
  });

  it("uses object key order when no explicit chain order is supplied", () => {
    const resolved = resolveChainOrder(
      { reverb: {}, amp: {}, noiseGate: {} },
      isKnownBlock,
    );

    expect(resolved.slice(0, 3)).toEqual(["reverb", "amp", "noiseGate"]);
    expect(new Set(resolved).size).toBe(9);
  });

  it("builds protocol variants and a chain payload with fixed framing", () => {
    const order: EffectBlock[] = ["noiseGate", "compressor", "efx"];
    const variants = buildChainSysExVariants(order);

    expect(variants.map(({ command }) => command)).toEqual([0x02, 0x01, 0x03]);
    expect(buildChainSysExFromOrder(order)).toEqual([
      0xf0, 0x43, 0x58, 0x70, 0x0d, 0x02, 0x00, 0x05, 0x01, 0x02, 0x0a, 0x0b,
      0x00, 0xf7,
    ]);
    expect(formatSysExHex([0, 15, 255])).toBe("00 0f ff");
  });

  it("produces stepwise transitions that end at the requested order", () => {
    const target = ["reverb", "noiseGate", "compressor"] as EffectBlock[];
    const steps = buildStepwiseChainOrders(
      { chainOrder: target },
      isKnownBlock,
    );

    expect(steps.at(-1)).toEqual(resolveChainOrder({ chainOrder: target }, isKnownBlock));
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.every((step) => new Set(step).size === 9)).toBe(true);
  });

  it("builds bypass and swap sync messages with the expected terminator", () => {
    expect(BYPASS_SYNC_SYSEX.at(-1)).toBe(0xf7);
    expect(buildSwapSyncSysEx(0x20).slice(-3)).toEqual([0x0b, 0x20, 0xf7]);
  });
});
