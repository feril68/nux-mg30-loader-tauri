import { MODEL_BASE_DICT } from "$lib/mg30/constants";
import { MIDI_TIMING } from "$lib/mg30/core/sysex";
import type {
  EffectBlock,
  MG30BlockConfig,
  MG30FullConfig,
} from "$lib/mg30/types/mg30";
import {
  getModelSourceBlock,
  getSwapTargetBlock,
  isSwappableBlock,
  SWAPPABLE_BLOCKS,
  type SwappableBlock,
} from "$lib/mg30/swap";

const PROCESSING_ORDER: EffectBlock[] = [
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
];

export interface ConfigLoaderCallbacks {
  isConnected(): boolean;
  wait(ms: number): Promise<void>;
  setBlockModel(
    block: EffectBlock,
    modelName: string,
    modelSourceBlock?: EffectBlock,
  ): void;
  setParam(
    block: EffectBlock,
    model: string,
    param: string,
    rawValue: number | string,
    modelSourceBlock?: EffectBlock,
  ): void;
  applySwapActivation(block: SwappableBlock): Promise<void>;
  applyConfiguredChainOrder(config: MG30FullConfig): Promise<void>;
}

function isKnownBlock(key: string): key is EffectBlock {
  return key in MODEL_BASE_DICT;
}

function isSwapEnabled(data: MG30BlockConfig): boolean {
  return data.isSwap === true;
}

export class MG30ConfigLoader {
  constructor(private readonly callbacks: ConfigLoaderCallbacks) {}

  async load(config: MG30FullConfig): Promise<void> {
    if (!this.callbacks.isConnected()) return;

    const hasSwapBlocks = this.hasSwapConfigured(config);
    const swapOccupancy = this.resolveSwapOccupancy(config);

    if (hasSwapBlocks) {
      await this.callbacks.applyConfiguredChainOrder(config);
      if (!this.callbacks.isConnected()) return;
    }

    for (const block of PROCESSING_ORDER) {
      if (!this.callbacks.isConnected()) return;
      if (this.shouldSkipBlockBySwapOccupancy(block, config, swapOccupancy)) {
        continue;
      }

      const data = config[block];
      if (!data || Object.keys(data).length === 0) continue;

      console.log(`--- Processing Block: ${block} ---`);
      if (block === "ir") {
        await this.handleIr(data);
      } else {
        await this.handleStandard(block, data);
      }
      await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);
    }

    if (!hasSwapBlocks) {
      if (!this.callbacks.isConnected()) return;
      await this.callbacks.applyConfiguredChainOrder(config);
    }
  }

  private hasSwapConfigured(config: MG30FullConfig): boolean {
    return SWAPPABLE_BLOCKS.some((block) => {
      const data = config[block];
      return !!data && isSwapEnabled(data);
    });
  }

  private resolveSwapOccupancy(
    config: MG30FullConfig,
  ): Partial<Record<EffectBlock, SwappableBlock>> {
    const occupancy: Partial<Record<EffectBlock, SwappableBlock>> = {};

    for (const source of SWAPPABLE_BLOCKS) {
      const data = config[source];
      if (!data || !isSwapEnabled(data)) continue;

      const target = getSwapTargetBlock(source);
      if (!target) continue;
      if (occupancy[target]) {
        console.warn(
          `MIDI -> Swap target '${target}' already claimed by '${occupancy[target]}'; ignoring conflicting swap from '${source}'`,
        );
        continue;
      }
      occupancy[target] = source;
    }

    return occupancy;
  }

  private shouldSkipBlockBySwapOccupancy(
    block: EffectBlock,
    config: MG30FullConfig,
    occupancy: Partial<Record<EffectBlock, SwappableBlock>>,
  ): boolean {
    const occupiedBy = occupancy[block];
    if (!occupiedBy || !isSwappableBlock(block)) return false;

    const blockData = config[block];
    if (blockData && isSwapEnabled(blockData)) return false;

    const sourceData = config[occupiedBy];
    if (!sourceData?.name || !blockData?.name) return false;

    const sourceModelSource = getModelSourceBlock(occupiedBy, sourceData);
    if (sourceModelSource !== block || sourceData.name !== blockData.name) {
      return false;
    }

    console.log(
      `MIDI -> Skip block ${block}: duplicate model '${blockData.name}' with swapped ${occupiedBy}`,
    );
    return true;
  }

  private async handleStandard(
    block: EffectBlock,
    data: MG30BlockConfig,
  ): Promise<void> {
    if (!data.name || !this.callbacks.isConnected()) return;
    const modelName = data.name;
    const modelSourceBlock = getModelSourceBlock(block, data);

    if (isSwappableBlock(block) && isSwapEnabled(data)) {
      await this.callbacks.applySwapActivation(block);
      if (!this.callbacks.isConnected()) return;
      await this.callbacks.wait(MIDI_TIMING.swapPostActivationDelayMs);
    }

    if (!this.callbacks.isConnected()) return;
    this.callbacks.setBlockModel(block, modelName, modelSourceBlock);
    await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);

    if (!data.parameter) return;
    for (const [param, value] of Object.entries(data.parameter)) {
      if (!this.callbacks.isConnected()) return;
      this.callbacks.setParam(block, modelName, param, value, modelSourceBlock);
      await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);
    }
  }

  private async handleIr(data: MG30BlockConfig): Promise<void> {
    const name = data.cabinetName;
    if (!name || !this.callbacks.isConnected()) return;

    this.callbacks.setBlockModel("ir", name);
    await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);

    if (data.micConfig?.irMicType) {
      if (!this.callbacks.isConnected()) return;
      this.callbacks.setParam("ir", name, "irMicType", data.micConfig.irMicType);
      await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);
    }
    if (data.micConfig?.irMicPosition) {
      if (!this.callbacks.isConnected()) return;
      this.callbacks.setParam(
        "ir",
        name,
        "irMicPosition",
        data.micConfig.irMicPosition,
      );
      await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);
    }

    if (!data.cabinetParameter) return;
    for (const [param, value] of Object.entries(data.cabinetParameter)) {
      if (!this.callbacks.isConnected()) return;
      this.callbacks.setParam("ir", name, param, value);
      await this.callbacks.wait(MIDI_TIMING.blockApplyDelayMs);
    }
  }
}
