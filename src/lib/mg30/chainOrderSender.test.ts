import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyConfiguredChainOrder,
  type ChainOrderTransport,
} from "$lib/mg30/chainOrderSender";
import { DEFAULT_MG30_CHAIN } from "$lib/mg30/configMutations";
import { MIDI_TIMING } from "$lib/mg30/core/sysex";
import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

const isKnownBlock = (key: string): key is EffectBlock =>
  DEFAULT_MG30_CHAIN.includes(key as EffectBlock);

describe("MIDI chain-order sender", () => {
  let connected: boolean;
  let transport: ChainOrderTransport;

  beforeEach(() => {
    connected = true;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    transport = {
      isConnected: () => connected,
      wait: vi.fn(async () => undefined),
      sendSysEx: vi.fn(async () => undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the fast path only for explicitly fast configurations", async () => {
    const config: MG30FullConfig = {
      reorderMode: "fast",
      chainOrder: DEFAULT_MG30_CHAIN,
    };

    await applyConfiguredChainOrder(config, isKnownBlock, transport);

    expect(transport.wait).toHaveBeenNthCalledWith(
      1,
      MIDI_TIMING.chainApplyDelayMs,
    );
    expect(transport.sendSysEx).toHaveBeenCalledTimes(3);
    expect(transport.wait).toHaveBeenCalledTimes(4);
    expect(transport.wait).toHaveBeenLastCalledWith(
      MIDI_TIMING.chainVariantDelayMs,
    );
  });

  it("repeats stable order passes and finishes with a final lock", async () => {
    await applyConfiguredChainOrder(
      { reorderMode: "stable", chainOrder: DEFAULT_MG30_CHAIN },
      isKnownBlock,
      transport,
    );

    expect(transport.sendSysEx).toHaveBeenCalledTimes(12);
    expect(transport.wait).toHaveBeenCalledWith(
      MIDI_TIMING.chainPassPauseMs,
    );
    expect(transport.wait).toHaveBeenLastCalledWith(
      MIDI_TIMING.chainFinalVariantDelayMs,
    );
  });

  it("stops after losing connection before sending chain variants", async () => {
    transport.wait = vi.fn(async () => {
      connected = false;
    });

    await applyConfiguredChainOrder(
      { reorderMode: "fast", chainOrder: DEFAULT_MG30_CHAIN },
      isKnownBlock,
      transport,
    );

    expect(transport.sendSysEx).not.toHaveBeenCalled();
  });
});
