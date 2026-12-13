import { MG30Engine } from "./core/midi-engine";
import {
  BYPASS_SYNC_SYSEX,
  MIDI_TIMING,
  SWAP_ACTIVATION_BY_BLOCK,
  buildSwapSyncSysEx,
} from "./core/sysex";
import { CC_MAPPING_DICT, MODEL_BASE_DICT, SCREEN_FOCUS_CC } from "./constants";
import type { EffectBlock, MG30FullConfig } from "./types/mg30";
import type { SwappableBlock } from "./swap";
import { resolveModelSelection, resolveParameterChange } from "./midiMapping";
import {
  applyConfiguredChainOrder as sendConfiguredChainOrder,
  type ChainOrderTransport,
} from "./chainOrderSender";
import { MG30ConfigLoader } from "./configLoader";

export class MG30Controller {
  private engine = new MG30Engine();
  private midiQueue: Promise<void> = Promise.resolve();
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFocusedBlock: EffectBlock | null = null;
  private lastFocusSentAt = 0;
  private readonly chainOrderTransport: ChainOrderTransport = {
    isConnected: () => this.ensureConnected(),
    sendSysEx: (bytes) => this.engine.sendSysEx(bytes),
    wait: (ms) => this.wait(ms),
  };
  private readonly configLoader = new MG30ConfigLoader({
    isConnected: () => this.ensureConnected(),
    wait: (ms) => this.wait(ms),
    setBlockModel: (block, modelName, modelSourceBlock) =>
      this.setBlockModel(block, modelName, modelSourceBlock),
    setParam: (block, model, param, value, modelSourceBlock) =>
      this.setParam(block, model, param, value, modelSourceBlock),
    applySwapActivation: (block) => this.applySwapActivation(block),
    applyConfiguredChainOrder: (config) => this.applyConfiguredChainOrder(config),
  });
  private readonly bypassSelectSequence: Array<{ cc: number; value: number }> = [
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
  async init(onChange: () => void): Promise<void> {
    await this.engine.setup(onChange);
  }

  get isConnected(): boolean {
    return this.engine.isConnected;
  }

  /** Timestamp of the last write to the pedal, exposed for the sync check. */
  get lastSendAt(): number {
    return this.engine.lastSendAt;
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
    bypassed = false,
  ): void {
    const command = resolveModelSelection(block, modelName, modelSourceBlock, bypassed);
    if (!command) return;

    this.engine.sendCC(command.cc, command.value);
    console.log(`MIDI -> Set ${block} to ${modelName} (source: ${modelSourceBlock})`);
  }

  setParam(
    block: EffectBlock,
    model: string,
    param: string,
    rawValue: number | string,
    modelSourceBlock: EffectBlock = block,
  ): void {
    const command = resolveParameterChange(block, model, param, rawValue, modelSourceBlock);
    if (!command) return;

    this.engine.sendCC(command.cc, command.value);
    console.log(
      `MIDI CC -> Block: ${block}, Param: ${param}, KnobIdx: ${command.knobIndex}, CC: ${command.cc}, Val: ${command.value}, Source: ${modelSourceBlock}`,
    );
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

  private async applyConfiguredChainOrder(config: MG30FullConfig): Promise<void> {
    await sendConfiguredChainOrder(
      config,
      (key): key is EffectBlock => key in MODEL_BASE_DICT,
      this.chainOrderTransport,
    );
  }

  /**
   * Moves the pedal's display to a block's edit screen so the hardware shows the
   * change being made. The pedal ignores frames sent less than ~40 ms apart, so
   * a burst of selections is coalesced into the last one instead of being lost.
   */
  focusBlock(block: EffectBlock): void {
    const slot = CC_MAPPING_DICT.select[block];
    if (slot === undefined) return;

    const now = Date.now();
    const isBounce =
      this.lastFocusedBlock === block &&
      now - this.lastFocusSentAt < MIDI_TIMING.screenFocusRepeatWindowMs;
    // Reopening a block later must focus again: the user may have paged the
    // pedal somewhere else in the meantime.
    if (isBounce) return;

    this.lastFocusedBlock = block;

    const wait = Math.max(0, MIDI_TIMING.screenFocusMinGapMs - (now - this.lastFocusSentAt));

    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      if (!this.ensureConnected()) return;
      this.engine.sendCC(SCREEN_FOCUS_CC, slot);
      this.lastFocusSentAt = Date.now();
    }, wait);
  }

  /** Forgets the last focused block, e.g. after the pedal was reconnected. */
  resetBlockFocus(): void {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    this.lastFocusedBlock = null;
    this.lastFocusSentAt = 0;
  }

  async loadConfig(config: MG30FullConfig): Promise<void> {
    return this.enqueueMidiTask(() => this.configLoader.load(config));
  }
}
