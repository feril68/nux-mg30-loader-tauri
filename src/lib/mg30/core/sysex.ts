import type { EffectBlock, MG30FullConfig } from "../types/mg30";
import type { SwappableBlock } from "../swap";

export type ReorderMode = "stable" | "fast";

export type SwapActivationConfig = {
  selectValue: number;
  knobValues: number[];
  syncTail: number;
  syncRepeat: number;
};

export const MIDI_TIMING = {
  /**
   * After a model switch, before its knobs. A model change rebuilds the pedal's
   * edit page, so it needs a little more room than a plain knob write.
   */
  blockModelDelayMs: 100,
  /**
   * Between knob CCs inside one block. The pedal ignores frames sent less than
   * ~40 ms apart; 55 ms is the documented floor with a small margin. Raise this
   * first if a loaded patch shows values that did not take.
   */
  blockParamDelayMs: 55,
  /** After a block is finished, before the next one starts. */
  blockApplyDelayMs: 80,
  swapPostActivationDelayMs: 120,
  swapActivationSelectDelayMs: 80,
  swapActivationKnobDelayMs: 80,
  swapActivationSyncRepeatDelayMs: 60,
  bypassStepDelayMs: 55,
  chainApplyDelayMs: 150,
  chainStepDelayMs: 120,
  chainVariantDelayMs: 60,
  chainPassPauseMs: 120,
  chainFinalVariantDelayMs: 60,
  /** The pedal ignores messages sent less than ~40 ms apart. */
  screenFocusMinGapMs: 50,
  /** A repeat of the same block within this window is ignored as a bounce. */
  screenFocusRepeatWindowMs: 1000,
} as const;

export const MOVABLE_CHAIN_BLOCKS: EffectBlock[] = [
  "noiseGate",
  "compressor",
  "efx",
  "amp",
  "ir",
  "eq",
  "mod",
  "delay",
  "reverb",
];

const CHAIN_BLOCK_CODE: Record<EffectBlock, number> = {
  wah: 0x00,
  compressor: 0x01,
  efx: 0x02,
  amp: 0x03,
  eq: 0x04,
  noiseGate: 0x05,
  mod: 0x06,
  delay: 0x07,
  reverb: 0x08,
  ir: 0x09,
};

const SYSEX_MANUFACTURER_PREFIX: number[] = [0xf0, 0x43, 0x58, 0x70, 0x0d];
const SYSEX_COMMAND_CANDIDATES: number[] = [0x02, 0x01, 0x03];
const SYSEX_PAGE = 0x00;
const SYSEX_FIXED_TAIL: number[] = [0x0a, 0x0b, 0x00, 0xf7];

export const BYPASS_SYNC_SYSEX: number[] = [
  ...SYSEX_MANUFACTURER_PREFIX,
  0x02,
  SYSEX_PAGE,
  0x05,
  0x01,
  0x02,
  0x03,
  0x09,
  0x04,
  0x06,
  0x07,
  0x08,
  ...SYSEX_FIXED_TAIL,
];

export const SWAP_ACTIVATION_BY_BLOCK: Record<SwappableBlock, SwapActivationConfig> = {
  compressor: {
    selectValue: 68,
    knobValues: [90, 50, 0, 0],
    syncTail: 0x08,
    syncRepeat: 1,
  },
  efx: {
    selectValue: 85,
    knobValues: [57, 50, 20, 6],
    syncTail: 0x10,
    syncRepeat: 2,
  },
  mod: {
    selectValue: 80,
    knobValues: [90, 50, 0, 0],
    syncTail: 0x20,
    syncRepeat: 6,
  },
};

export function buildSwapSyncSysEx(tailValue: number): number[] {
  return [
    ...SYSEX_MANUFACTURER_PREFIX,
    0x02,
    SYSEX_PAGE,
    0x05,
    0x01,
    0x02,
    0x03,
    0x09,
    0x04,
    0x06,
    0x07,
    0x08,
    0x0a,
    0x0b,
    tailValue,
    0xf7,
  ];
}

export function buildChainSysExFromOrder(
  chainOrder: EffectBlock[],
  command: number = 0x02,
): number[] {
  const chainPayload = chainOrder.map((block) => CHAIN_BLOCK_CODE[block]);
  return [...SYSEX_MANUFACTURER_PREFIX, command, SYSEX_PAGE, ...chainPayload, ...SYSEX_FIXED_TAIL];
}

export function formatSysExHex(bytes: number[]): string {
  return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
}

export function buildChainSysExVariants(
  chainOrder: EffectBlock[],
): Array<{ command: number; bytes: number[] }> {
  return SYSEX_COMMAND_CANDIDATES.map((command) => ({
    command,
    bytes: buildChainSysExFromOrder(chainOrder, command),
  }));
}

export function resolveChainOrder(
  config: MG30FullConfig,
  isKnownBlock: (key: string) => key is EffectBlock,
): EffectBlock[] {
  const fromChainOrder = Array.isArray(config.chainOrder)
    ? config.chainOrder.filter((block): block is EffectBlock =>
        MOVABLE_CHAIN_BLOCKS.includes(block),
      )
    : [];

  if (fromChainOrder.length > 0) {
    const uniqueExplicitOrder = [...new Set(fromChainOrder)];
    return [
      ...uniqueExplicitOrder,
      ...MOVABLE_CHAIN_BLOCKS.filter((block) => !uniqueExplicitOrder.includes(block)),
    ];
  }

  const jsonChainOrder = Object.keys(config).filter(
    (key): key is EffectBlock =>
      isKnownBlock(key) && MOVABLE_CHAIN_BLOCKS.includes(key as EffectBlock),
  );

  const uniqueJsonOrder = [...new Set(jsonChainOrder)];
  return [
    ...uniqueJsonOrder,
    ...MOVABLE_CHAIN_BLOCKS.filter((block) => !uniqueJsonOrder.includes(block)),
  ];
}

export function buildStepwiseChainOrders(
  config: MG30FullConfig,
  isKnownBlock: (key: string) => key is EffectBlock,
): EffectBlock[][] {
  const targetOrder = resolveChainOrder(config, isKnownBlock);
  const currentOrder = [...MOVABLE_CHAIN_BLOCKS];
  const sequence: EffectBlock[][] = [];

  for (let targetIndex = 0; targetIndex < targetOrder.length; targetIndex += 1) {
    const block = targetOrder[targetIndex];
    let currentIndex = currentOrder.indexOf(block);

    while (currentIndex > targetIndex) {
      const leftBlock = currentOrder[currentIndex - 1];
      currentOrder[currentIndex - 1] = currentOrder[currentIndex];
      currentOrder[currentIndex] = leftBlock;
      currentIndex -= 1;
      sequence.push([...currentOrder]);
    }
  }

  if (sequence.length === 0) {
    sequence.push([...targetOrder]);
  }

  return sequence;
}
