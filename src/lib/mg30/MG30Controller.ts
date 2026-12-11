import { MG30Engine } from "./core/midi-engine";
import { scaleToMidi } from "./core/scaler";
import {
  BYPASS_SYNC_SYSEX,
  MIDI_TIMING,
  MOVABLE_CHAIN_BLOCKS,
  SWAP_ACTIVATION_BY_BLOCK,
  buildChainSysExVariants,
  buildStepwiseChainOrders,
  buildSwapSyncSysEx,
  formatSysExHex,
  resolveChainOrder,
  type ReorderMode,
} from "./core/sysex";
import { CC_MAPPING_DICT, MODEL_BASE_DICT } from "./constants";
import type {
  EffectBlock,
  MG30FullConfig,
  MG30BlockConfig,
} from "./types/mg30";
import {
  getModelSourceBlock,
  getSwapTargetBlock,
  isSwappableBlock,
  SWAPPABLE_BLOCKS,
  type SwappableBlock,
} from "./swap";

type SwapRoute = `${SwappableBlock}->${EffectBlock}`;
type IrCabinetConfig = { parameter?: string[] };
type StandardModelSourceBlock = Exclude<EffectBlock, "ir">;

export class MG30Controller {
  private engine = new MG30Engine();
  private midiQueue: Promise<void> = Promise.resolve();
  private readonly stableReorderMode: ReorderMode = "stable";
  private readonly defaultProcessingOrder: EffectBlock[] = [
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
  private readonly bypassSelectSequence: Array<{ cc: number; value: number }> =
    [
      { cc: 1, value: 67 },
      { cc: 2, value: 66 },
      { cc: 3, value: 92 },
      { cc: 4, value: 65 },
      { cc: 5, value: 65 },
      { cc: 6, value: 67 },
      { cc: 7, value: 66 },
      { cc: 8, value: 65 },
      { cc: 9, value: 67 },
      { cc: 10, value: 65 },
    ];
  private readonly swapModelSelectOffsetByRoute: Partial<
    Record<SwapRoute, number>
  > = {
    "compressor->efx": 3,
    "efx->mod": 20,
    "mod->efx": 15,
  };

  async init(onChange: () => void): Promise<void> {
    await this.engine.setup(onChange);
  }

  get isConnected(): boolean {
    return this.engine.isConnected;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private enqueueMidiTask<T>(task: () => Promise<T>): Promise<T> {
    const run = this.midiQueue.then(task, task);
    this.midiQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private ensureConnected(): boolean {
    return this.engine.isConnected;
  }

  setBlockModel(
    block: EffectBlock,
    modelName: string,
    modelSourceBlock: EffectBlock = block,
  ): void {
    if (!MODEL_BASE_DICT[modelSourceBlock]) return;

    const cc = CC_MAPPING_DICT.select[block];
    const models = this.getModelList(modelSourceBlock);

    const index = models.indexOf(modelName);
    if (cc !== undefined && index !== -1) {
      const selectValue = this.resolveModelSelectValue(
        block,
        modelSourceBlock,
        index,
      );
      this.engine.sendCC(cc, selectValue);
      console.log(
        `MIDI -> Set ${block} to ${modelName} (source: ${modelSourceBlock})`,
      );
    }
  }

  setParam(
    block: EffectBlock,
    model: string,
    param: string,
    rawValue: number | string,
    modelSourceBlock: EffectBlock = block,
  ): void {
    const scaledValue = this.resolveScaledValue(param, rawValue);
    const modelKey = this.normalizeModelKey(model);
    const knobIdx = this.resolveKnobIndex(
      block,
      modelSourceBlock,
      modelKey,
      param,
    );

    if (knobIdx !== -1) {
      const blockKnobs = CC_MAPPING_DICT.knob[block] as Record<number, number>;
      const cc = blockKnobs?.[knobIdx];

      if (cc !== undefined) {
        this.engine.sendCC(cc, scaledValue);
        console.log(
          `MIDI CC -> Block: ${block}, Param: ${param}, KnobIdx: ${knobIdx}, CC: ${cc}, Val: ${scaledValue}, Source: ${modelSourceBlock}`,
        );
      }
    }
  }

  async resetAllBlocksToBypass(): Promise<void> {
    return this.enqueueMidiTask(async () => {
      if (!this.ensureConnected()) return;

      for (const { cc, value } of this.bypassSelectSequence) {
        if (!this.ensureConnected()) return;
        this.engine.sendCC(cc, value);
        await this.wait(MIDI_TIMING.bypassStepDelayMs);
      }

      if (!this.ensureConnected()) return;
      await this.engine.sendSysEx(BYPASS_SYNC_SYSEX);
    });
  }

  private getModelList(modelSourceBlock: EffectBlock): string[] {
    if (modelSourceBlock === "ir") {
      return Object.keys(MODEL_BASE_DICT.ir.irCabinet);
    }

    return Object.keys(MODEL_BASE_DICT[modelSourceBlock]);
  }

  private normalizeModelKey(model: string): string {
    return model.replace(/_([a-z])/g, (group) => group[1].toUpperCase());
  }

  private resolveScaledValue(param: string, rawValue: number | string): number {
    if (typeof rawValue === "number") {
      return scaleToMidi(param, rawValue);
    }

    return this.resolveIrOptionValue(param, rawValue);
  }

  private resolveIrOptionValue(param: string, rawValue: string): number {
    if (param === "irMicType") {
      const idx = Object.keys(MODEL_BASE_DICT.ir.irMicType).indexOf(rawValue);
      return idx >= 0 ? idx : 0;
    }

    if (param === "irMicPosition") {
      const idx = Object.keys(MODEL_BASE_DICT.ir.irMicPosition).indexOf(
        rawValue,
      );
      return idx >= 0 ? idx : 0;
    }

    return 0;
  }

  private resolveKnobIndex(
    block: EffectBlock,
    modelSourceBlock: EffectBlock,
    modelKey: string,
    param: string,
  ): number {
    if (block === "ir") {
      return this.resolveIrKnobIndex(modelKey, param);
    }

    if (modelSourceBlock === "ir") {
      return -1;
    }

    return this.resolveStandardKnobIndex(modelSourceBlock, modelKey, param);
  }

  private resolveIrKnobIndex(modelKey: string, param: string): number {
    if (param === "irMicType") {
      return 1;
    }

    if (param === "irMicPosition") {
      return 2;
    }

    const cabinet = (
      MODEL_BASE_DICT.ir.irCabinet as Record<
        string,
        IrCabinetConfig | undefined
      >
    )[modelKey];
    const paramsList = cabinet?.parameter;
    if (!paramsList) {
      return -1;
    }

    const pIdx = paramsList.indexOf(param);
    return pIdx === -1 ? -1 : pIdx + 3;
  }

  private resolveStandardKnobIndex(
    modelSourceBlock: StandardModelSourceBlock,
    modelKey: string,
    param: string,
  ): number {
    const paramsList = (
      MODEL_BASE_DICT[modelSourceBlock] as Record<string, string[]>
    )[modelKey];
    if (!paramsList) {
      return -1;
    }

    const paramIndex = paramsList.indexOf(param);
    return paramIndex === -1 ? -1 : paramIndex + 1;
  }

  private isKnownBlock = (key: string): key is EffectBlock => {
    return key in MODEL_BASE_DICT;
  };

  private isSwapEnabled(data: MG30BlockConfig): boolean {
    return data.isSwap === true;
  }

  private resolveModelSelectValue(
    block: EffectBlock,
    modelSourceBlock: EffectBlock,
    modelIndex: number,
  ): number {
    const baseSelectValue = modelIndex + 1;

    if (!isSwappableBlock(block) || block === modelSourceBlock) {
      return baseSelectValue;
    }

    const route = `${block}->${modelSourceBlock}` as SwapRoute;
    const routeOffset = this.swapModelSelectOffsetByRoute[route];
    if (routeOffset === undefined) {
      return baseSelectValue;
    }

    return baseSelectValue + routeOffset;
  }

  private async applySwapActivation(block: SwappableBlock): Promise<void> {
    if (!this.ensureConnected()) return;

    const activation = SWAP_ACTIVATION_BY_BLOCK[block];
    const selectCc = CC_MAPPING_DICT.select[block];
    const knobMap = CC_MAPPING_DICT.knob[block] as Record<number, number>;

    this.engine.sendCC(selectCc, activation.selectValue);
    await this.wait(MIDI_TIMING.swapActivationSelectDelayMs);
    if (!this.ensureConnected()) return;

    activation.knobValues.forEach((value, index) => {
      const cc = knobMap[index + 1];
      if (cc !== undefined) {
        this.engine.sendCC(cc, value);
      }
    });

    await this.wait(MIDI_TIMING.swapActivationKnobDelayMs);
    if (!this.ensureConnected()) return;

    const syncBytes = buildSwapSyncSysEx(activation.syncTail);

    for (let pass = 0; pass < activation.syncRepeat; pass += 1) {
      if (!this.ensureConnected()) return;
      await this.engine.sendSysEx(syncBytes);
      await this.wait(MIDI_TIMING.swapActivationSyncRepeatDelayMs);
    }

    console.log(`MIDI -> Activated swap for ${block}`);
  }

  private resolveReorderMode(config: MG30FullConfig): ReorderMode {
    if (config.reorderMode === "fast") {
      return "fast";
    }
    return this.stableReorderMode;
  }

  private async sendChainOrderVariants(
    chainOrder: EffectBlock[],
    logLabel: string,
  ): Promise<void> {
    const variants = buildChainSysExVariants(chainOrder);
    for (const variant of variants) {
      if (!this.ensureConnected()) return;
      console.log(
        `MIDI SysEx -> Chain order ${logLabel} cmd=${variant.command.toString(16).padStart(2, "0")}: ${formatSysExHex(variant.bytes)}`,
      );
      await this.engine.sendSysEx(variant.bytes);
      await this.wait(MIDI_TIMING.chainVariantDelayMs);
    }
  }

  private async applyChainOrderSequence(
    chainOrderSequence: EffectBlock[][],
    passLabel: string,
    stepDelayMs: number,
  ): Promise<void> {
    for (const [index, chainOrder] of chainOrderSequence.entries()) {
      if (!this.ensureConnected()) return;
      await this.sendChainOrderVariants(
        chainOrder,
        `${passLabel} [${index + 1}/${chainOrderSequence.length}]`,
      );

      await this.wait(stepDelayMs);
    }
  }

  private async applyStableChainOrder(config: MG30FullConfig): Promise<void> {
    const chainOrderSequence = buildStepwiseChainOrders(
      config,
      this.isKnownBlock,
    );

    await this.wait(MIDI_TIMING.chainApplyDelayMs);
    if (!this.ensureConnected()) return;

    await this.applyChainOrderSequence(
      chainOrderSequence,
      "apply",
      MIDI_TIMING.chainStepDelayMs,
    );
    await this.applyChainOrderSequence(
      chainOrderSequence,
      "final-pass-1",
      MIDI_TIMING.chainStepDelayMs,
    );

    await this.wait(MIDI_TIMING.chainPassPauseMs);
    if (!this.ensureConnected()) return;

    await this.applyChainOrderSequence(
      chainOrderSequence,
      "final-pass-2",
      MIDI_TIMING.chainStepDelayMs,
    );

    const finalChainOrder = resolveChainOrder(config, this.isKnownBlock);
    for (const variant of buildChainSysExVariants(finalChainOrder)) {
      if (!this.ensureConnected()) return;
      console.log(
        `MIDI SysEx -> Chain order final-lock cmd=${variant.command.toString(16).padStart(2, "0")}: ${formatSysExHex(variant.bytes)}`,
      );
      await this.engine.sendSysEx(variant.bytes);
      await this.wait(MIDI_TIMING.chainFinalVariantDelayMs);
    }
  }

  private async applyFastChainOrder(config: MG30FullConfig): Promise<void> {
    const finalChainOrder = resolveChainOrder(config, this.isKnownBlock);
    await this.wait(MIDI_TIMING.chainApplyDelayMs);
    if (!this.ensureConnected()) return;
    await this.sendChainOrderVariants(finalChainOrder, "fast");
  }

  private hasSwapConfigured(config: MG30FullConfig): boolean {
    return SWAPPABLE_BLOCKS.some((block) => {
      const data = config[block];
      return !!data && this.isSwapEnabled(data);
    });
  }

  private async applyConfiguredChainOrder(
    config: MG30FullConfig,
  ): Promise<void> {
    const reorderMode = this.resolveReorderMode(config);
    if (reorderMode === "fast") {
      await this.applyFastChainOrder(config);
    } else {
      await this.applyStableChainOrder(config);
    }
  }

  private resolveSwapOccupancy(
    config: MG30FullConfig,
  ): Partial<Record<EffectBlock, SwappableBlock>> {
    const occupancy: Partial<Record<EffectBlock, SwappableBlock>> = {};

    for (const source of SWAPPABLE_BLOCKS) {
      const data = config[source];
      if (!data || !this.isSwapEnabled(data)) continue;

      const target = getSwapTargetBlock(source);
      if (target) {
        if (occupancy[target]) {
          console.warn(
            `MIDI -> Swap target '${target}' already claimed by '${occupancy[target]}'; ignoring conflicting swap from '${source}'`,
          );
          continue;
        }
        occupancy[target] = source;
      }
    }

    return occupancy;
  }

  private shouldSkipBlockBySwapOccupancy(
    block: EffectBlock,
    config: MG30FullConfig,
    occupancy: Partial<Record<EffectBlock, SwappableBlock>>,
  ): boolean {
    const occupiedBy = occupancy[block];
    if (!occupiedBy) return false;

    if (!isSwappableBlock(block)) {
      return false;
    }

    const blockData = config[block];
    const blockIsSwapped = !!blockData && this.isSwapEnabled(blockData);

    if (blockIsSwapped) {
      return false;
    }

    const sourceData = config[occupiedBy];
    if (!sourceData?.name || !blockData?.name) {
      return false;
    }

    const sourceModelSource = getModelSourceBlock(occupiedBy, sourceData);
    if (sourceModelSource !== block) {
      return false;
    }

    if (sourceData.name !== blockData.name) {
      return false;
    }

    console.log(
      `MIDI -> Skip block ${block}: duplicate model '${blockData.name}' with swapped ${occupiedBy}`,
    );
    return true;
  }

  async loadConfig(config: MG30FullConfig): Promise<void> {
    return this.enqueueMidiTask(async () => {
      if (!this.ensureConnected()) return;

      const processingOrder = this.defaultProcessingOrder;
      const hasSwapBlocks = this.hasSwapConfigured(config);
      const swapOccupancy = this.resolveSwapOccupancy(config);

      if (hasSwapBlocks) {
        await this.applyConfiguredChainOrder(config);
        if (!this.ensureConnected()) return;
      }

      for (const blockKey of processingOrder) {
        if (!this.ensureConnected()) return;

        if (
          this.shouldSkipBlockBySwapOccupancy(blockKey, config, swapOccupancy)
        ) {
          continue;
        }

        const data = config[blockKey];
        if (!data || Object.keys(data).length === 0) continue;

        console.log(`--- Processing Block: ${blockKey} ---`);

        if (blockKey === "ir") {
          await this.handleIR(data);
        } else {
          await this.handleStandard(blockKey, data);
        }

        await this.wait(MIDI_TIMING.blockApplyDelayMs);
      }

      if (!hasSwapBlocks) {
        if (!this.ensureConnected()) return;
        await this.applyConfiguredChainOrder(config);
      }
    });
  }

  private async handleStandard(
    block: EffectBlock,
    data: MG30BlockConfig,
  ): Promise<void> {
    if (!data.name || !this.ensureConnected()) return;
    const modelName = data.name;

    const modelSourceBlock = getModelSourceBlock(block, data);

    if (isSwappableBlock(block) && this.isSwapEnabled(data)) {
      await this.applySwapActivation(block);
      if (!this.ensureConnected()) return;
      await this.wait(MIDI_TIMING.swapPostActivationDelayMs);
    }

    if (!this.ensureConnected()) return;
    this.setBlockModel(block, modelName, modelSourceBlock);
    await this.wait(MIDI_TIMING.blockApplyDelayMs);

    if (data.parameter) {
      for (const [p, v] of Object.entries(data.parameter)) {
        if (!this.ensureConnected()) return;
        this.setParam(block, modelName, p, v, modelSourceBlock);
        await this.wait(MIDI_TIMING.blockApplyDelayMs);
      }
    }
  }

  private async handleIR(data: MG30BlockConfig): Promise<void> {
    const name = data.cabinetName;
    if (!name || !this.ensureConnected()) return;

    this.setBlockModel("ir", name);
    await this.wait(MIDI_TIMING.blockApplyDelayMs);

    if (data.micConfig) {
      if (data.micConfig.irMicType) {
        if (!this.ensureConnected()) return;
        this.setParam("ir", name, "irMicType", data.micConfig.irMicType);
        await this.wait(MIDI_TIMING.blockApplyDelayMs);
      }
      if (data.micConfig.irMicPosition) {
        if (!this.ensureConnected()) return;
        this.setParam(
          "ir",
          name,
          "irMicPosition",
          data.micConfig.irMicPosition,
        );
        await this.wait(MIDI_TIMING.blockApplyDelayMs);
      }
    }

    if (data.cabinetParameter) {
      for (const [p, v] of Object.entries(data.cabinetParameter)) {
        if (!this.ensureConnected()) return;
        this.setParam("ir", name, p, v);
        await this.wait(MIDI_TIMING.blockApplyDelayMs);
      }
    }
  }
}

export { MOVABLE_CHAIN_BLOCKS };
