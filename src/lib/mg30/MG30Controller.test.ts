import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BYPASS_SYNC_SYSEX,
  buildChainSysExVariants,
  buildSwapSyncSysEx,
  SWAP_ACTIVATION_BY_BLOCK,
} from "$lib/mg30/core/sysex";
import { CC_MAPPING_DICT } from "$lib/mg30/constants";
import { resolveModelSelection, resolveParameterChange } from "./midiMapping";
import { MG30Controller } from "./MG30Controller";

const midi = vi.hoisted(() => ({
  list: vi.fn(),
  connect: vi.fn(),
  send: vi.fn(),
}));

vi.mock("$lib/api", () => ({ api: { midi } }));

describe("MG30Controller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    midi.list.mockReset();
    midi.connect.mockReset();
    midi.send.mockReset();
    midi.list.mockResolvedValue({ inputs: [], outputs: ["MG-30"] });
    midi.connect.mockResolvedValue({
      connected: true,
      selectedOutput: "MG-30",
      inputs: [],
      outputs: ["MG-30"],
    });
    midi.send.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports initial connection and disconnect transitions", async () => {
    midi.list
      .mockResolvedValueOnce({ inputs: [], outputs: ["MG-30"] })
      .mockResolvedValue({ inputs: [], outputs: [] });
    const controller = new MG30Controller();
    const onChange = vi.fn();

    await controller.init(onChange);
    expect(controller.isConnected).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);

    expect(controller.isConnected).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("sends mapped commands only while connected", async () => {
    const controller = new MG30Controller();

    controller.setBlockModel("compressor", "studioComp");
    controller.setParam("compressor", "studioComp", "threshold", 50);
    expect(midi.send).not.toHaveBeenCalled();

    await controller.init(vi.fn());
    controller.setBlockModel("compressor", "studioComp");
    controller.setParam("compressor", "studioComp", "threshold", 50);

    const model = resolveModelSelection("compressor", "studioComp", "compressor");
    const parameter = resolveParameterChange(
      "compressor",
      "studioComp",
      "threshold",
      50,
      "compressor",
    );
    expect(midi.send).toHaveBeenNthCalledWith(1, [0xb0, model?.cc, model?.value]);
    expect(midi.send).toHaveBeenNthCalledWith(2, [0xb0, parameter?.cc, parameter?.value]);
  });

  it("serializes bypass reset before configuration loading", async () => {
    const controller = new MG30Controller();
    await controller.init(vi.fn());

    const reset = controller.resetAllBlocksToBypass();
    const config = {
      noiseGate: { name: "noiseGate", parameter: { sens: 32 } },
      reorderMode: "fast" as const,
    };
    const load = controller.loadConfig(config);

    await Promise.resolve();
    expect(midi.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all([reset, load]);

    const sent = midi.send.mock.calls.map(([data]) => data as number[]);
    expect(sent[0]).toEqual([0xb0, 1, 67]);
    expect(sent[9]).toEqual([0xb0, 10, 65]);
    expect(sent[10]).toEqual(BYPASS_SYNC_SYSEX);

    const model = resolveModelSelection("noiseGate", "noiseGate", "noiseGate");
    const parameter = resolveParameterChange("noiseGate", "noiseGate", "sens", 32, "noiseGate");
    expect(sent[11]).toEqual([0xb0, model?.cc, model?.value]);
    expect(sent[12]).toEqual([0xb0, parameter?.cc, parameter?.value]);
    expect(sent.slice(13)).toEqual(
      buildChainSysExVariants([
        "noiseGate",
        "compressor",
        "efx",
        "amp",
        "ir",
        "eq",
        "mod",
        "delay",
        "reverb",
      ]).map(({ bytes }) => bytes),
    );
  });

  it("activates a swapped block before sending its model command", async () => {
    const controller = new MG30Controller();
    await controller.init(vi.fn());

    const load = controller.loadConfig({
      compressor: { isSwap: true, name: "rcBoost" },
      reorderMode: "fast",
    });
    await vi.advanceTimersByTimeAsync(5000);
    await load;

    const sent = midi.send.mock.calls.map(([data]) => data as number[]);
    const activation = SWAP_ACTIVATION_BY_BLOCK.compressor;
    const selectCommandIndex = sent.findIndex(
      (data) => data[0] === 0xb0 && data[1] === 1 && data[2] === activation.selectValue,
    );
    expect(selectCommandIndex).toBeGreaterThanOrEqual(0);

    const knobIndexes = [1, 2, 3, 4] as const;
    activation.knobValues.forEach((value, index) => {
      expect(sent).toContainEqual([
        0xb0,
        CC_MAPPING_DICT.knob.compressor[knobIndexes[index]],
        value,
      ]);
    });
    expect(sent).toContainEqual(buildSwapSyncSysEx(activation.syncTail));

    const model = resolveModelSelection("compressor", "rcBoost", "efx");
    const modelCommandIndex = sent.findIndex(
      (data) => data[0] === 0xb0 && data[1] === model?.cc && data[2] === model?.value,
    );
    expect(modelCommandIndex).toBeGreaterThan(selectCommandIndex);
  });

  it("continues queued work after a MIDI sequence rejects", async () => {
    const controller = new MG30Controller();
    await controller.init(vi.fn());
    midi.send.mockImplementation(async (data: number[]) => {
      if (data.join(",") === BYPASS_SYNC_SYSEX.join(",")) {
        throw new Error("transport rejected bypass sync");
      }
    });

    const reset = controller.resetAllBlocksToBypass();
    const resetError = expect(reset).rejects.toThrow("transport rejected bypass sync");
    const load = controller.loadConfig({
      noiseGate: { name: "noiseGate" },
      chainOrder: ["amp", "noiseGate"],
      reorderMode: "fast",
    });

    await vi.advanceTimersByTimeAsync(5000);
    await resetError;
    await load;

    const model = resolveModelSelection("noiseGate", "noiseGate", "noiseGate");
    expect(midi.send).toHaveBeenCalledWith([0xb0, model?.cc, model?.value]);
  });

  describe("screen focus", () => {
    const focusSends = () =>
      midi.send.mock.calls.filter((call) => call[0]?.[1] === 78).map((call) => call[0]);

    it("moves the pedal's display to the edited block without switching it", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("noiseGate");
      await vi.advanceTimersByTimeAsync(0);

      expect(focusSends()).toEqual([[0xb0, 78, 5]]);
      // Only CC 78 was sent: the model switch CC must not fire.
      expect(midi.send).toHaveBeenCalledTimes(1);
    });

    it("does not repeat the same block within the bounce window", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);
      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(200);

      expect(focusSends()).toEqual([[0xb0, 78, 3]]);
    });

    it("focuses the same block again once the window has passed", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);
      // The user paged the pedal away and reopened the block.
      await vi.advanceTimersByTimeAsync(1200);
      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);

      expect(focusSends()).toEqual([
        [0xb0, 78, 3],
        [0xb0, 78, 3],
      ]);
    });

    it("coalesces a burst of selections into the last block", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("noiseGate");
      controller.focusBlock("efx");
      controller.focusBlock("reverb");
      await vi.advanceTimersByTimeAsync(0);

      expect(focusSends()).toEqual([[0xb0, 78, 8]]);
    });

    it("waits out the gap the pedal needs between messages", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);
      controller.focusBlock("efx");

      await vi.advanceTimersByTimeAsync(40);
      expect(focusSends()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(20);
      expect(focusSends()).toEqual([
        [0xb0, 78, 3],
        [0xb0, 78, 2],
      ]);
    });

    it("sends nothing when the pedal is not connected", async () => {
      const controller = new MG30Controller();

      controller.focusBlock("delay");
      await vi.advanceTimersByTimeAsync(200);

      expect(focusSends()).toHaveLength(0);
    });

    it("forgets the last block after a reset so it can be re-sent", async () => {
      const controller = new MG30Controller();
      await controller.init(() => undefined);

      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);
      controller.resetBlockFocus();
      controller.focusBlock("amp");
      await vi.advanceTimersByTimeAsync(0);

      expect(focusSends()).toHaveLength(2);
    });
  });
});
