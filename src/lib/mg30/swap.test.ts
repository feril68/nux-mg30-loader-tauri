import { describe, expect, it } from "vitest";
import {
  getModelSourceBlock,
  getSwapTargetBlock,
  isSwappableBlock,
  SWAPPABLE_BLOCKS,
  SWAP_TARGETS,
} from "$lib/mg30/swap";

describe("MG-30 swap helpers", () => {
  it("identifies swappable blocks and their targets", () => {
    expect(SWAPPABLE_BLOCKS).toEqual(["compressor", "efx", "mod"]);
    expect(isSwappableBlock("compressor")).toBe(true);
    expect(isSwappableBlock("efx")).toBe(true);
    expect(isSwappableBlock("mod")).toBe(true);
    expect(isSwappableBlock("amp")).toBe(false);
    expect(SWAP_TARGETS).toEqual({
      compressor: "efx",
      efx: "mod",
      mod: "efx",
    });
    expect(getSwapTargetBlock("compressor")).toBe("efx");
    expect(getSwapTargetBlock("mod")).toBe("efx");
    expect(getSwapTargetBlock("amp")).toBeNull();
  });

  it("uses the swapped model source only for enabled swappable blocks", () => {
    expect(getModelSourceBlock("compressor", { isSwap: true })).toBe("efx");
    expect(getModelSourceBlock("efx", { isSwap: true })).toBe("mod");
    expect(getModelSourceBlock("mod", { isSwap: true })).toBe("efx");
    expect(getModelSourceBlock("compressor", { isSwap: false })).toBe(
      "compressor",
    );
    expect(getModelSourceBlock("compressor")).toBe("compressor");
    expect(getModelSourceBlock("amp", { isSwap: true })).toBe("amp");
  });
});
