import {
  MIDI_TIMING,
  buildChainSysExVariants,
  buildStepwiseChainOrders,
  formatSysExHex,
  resolveChainOrder,
  type ReorderMode,
} from "$lib/mg30/core/sysex";
import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

export interface ChainOrderTransport {
  isConnected(): boolean;
  sendSysEx(bytes: number[]): Promise<void>;
  wait(ms: number): Promise<void>;
}

async function sendChainOrderVariants(
  chainOrder: EffectBlock[],
  logLabel: string,
  transport: ChainOrderTransport,
): Promise<void> {
  const variants = buildChainSysExVariants(chainOrder);
  for (const variant of variants) {
    if (!transport.isConnected()) return;
    console.log(
      `MIDI SysEx -> Chain order ${logLabel} cmd=${variant.command.toString(16).padStart(2, "0")}: ${formatSysExHex(variant.bytes)}`,
    );
    await transport.sendSysEx(variant.bytes);
    await transport.wait(MIDI_TIMING.chainVariantDelayMs);
  }
}

async function applyChainOrderSequence(
  chainOrderSequence: EffectBlock[][],
  passLabel: string,
  stepDelayMs: number,
  transport: ChainOrderTransport,
): Promise<void> {
  for (const [index, chainOrder] of chainOrderSequence.entries()) {
    if (!transport.isConnected()) return;
    await sendChainOrderVariants(
      chainOrder,
      `${passLabel} [${index + 1}/${chainOrderSequence.length}]`,
      transport,
    );
    await transport.wait(stepDelayMs);
  }
}

async function applyStableChainOrder(
  config: MG30FullConfig,
  isKnownBlock: (key: string) => key is EffectBlock,
  transport: ChainOrderTransport,
): Promise<void> {
  const chainOrderSequence = buildStepwiseChainOrders(config, isKnownBlock);

  await transport.wait(MIDI_TIMING.chainApplyDelayMs);
  if (!transport.isConnected()) return;

  await applyChainOrderSequence(
    chainOrderSequence,
    "apply",
    MIDI_TIMING.chainStepDelayMs,
    transport,
  );
  await applyChainOrderSequence(
    chainOrderSequence,
    "final-pass-1",
    MIDI_TIMING.chainStepDelayMs,
    transport,
  );

  await transport.wait(MIDI_TIMING.chainPassPauseMs);
  if (!transport.isConnected()) return;

  await applyChainOrderSequence(
    chainOrderSequence,
    "final-pass-2",
    MIDI_TIMING.chainStepDelayMs,
    transport,
  );

  const finalChainOrder = resolveChainOrder(config, isKnownBlock);
  for (const variant of buildChainSysExVariants(finalChainOrder)) {
    if (!transport.isConnected()) return;
    console.log(
      `MIDI SysEx -> Chain order final-lock cmd=${variant.command.toString(16).padStart(2, "0")}: ${formatSysExHex(variant.bytes)}`,
    );
    await transport.sendSysEx(variant.bytes);
    await transport.wait(MIDI_TIMING.chainFinalVariantDelayMs);
  }
}

async function applyFastChainOrder(
  config: MG30FullConfig,
  isKnownBlock: (key: string) => key is EffectBlock,
  transport: ChainOrderTransport,
): Promise<void> {
  const finalChainOrder = resolveChainOrder(config, isKnownBlock);
  await transport.wait(MIDI_TIMING.chainApplyDelayMs);
  if (!transport.isConnected()) return;
  await sendChainOrderVariants(finalChainOrder, "fast", transport);
}

export async function applyConfiguredChainOrder(
  config: MG30FullConfig,
  isKnownBlock: (key: string) => key is EffectBlock,
  transport: ChainOrderTransport,
): Promise<void> {
  const reorderMode: ReorderMode =
    config.reorderMode === "fast" ? "fast" : "stable";
  if (reorderMode === "fast") {
    await applyFastChainOrder(config, isKnownBlock, transport);
    return;
  }
  await applyStableChainOrder(config, isKnownBlock, transport);
}
