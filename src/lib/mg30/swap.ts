import type { EffectBlock, MG30BlockConfig } from "./types/mg30";

export type SwappableBlock = "compressor" | "efx" | "mod";

export const SWAPPABLE_BLOCKS: readonly SwappableBlock[] = [
  "compressor",
  "efx",
  "mod",
];

export const SWAP_TARGETS: Record<SwappableBlock, EffectBlock> = {
  compressor: "efx",
  efx: "mod",
  mod: "efx",
};

export function isSwappableBlock(block: EffectBlock): block is SwappableBlock {
  return (SWAPPABLE_BLOCKS as readonly EffectBlock[]).includes(block);
}

export function getSwapTargetBlock(block: EffectBlock): EffectBlock | null {
  return isSwappableBlock(block) ? SWAP_TARGETS[block] : null;
}

export function getModelSourceBlock(
  block: EffectBlock,
  blockCfg?: MG30BlockConfig,
): EffectBlock {
  if (blockCfg?.isSwap && isSwappableBlock(block)) {
    return SWAP_TARGETS[block];
  }
  return block;
}
