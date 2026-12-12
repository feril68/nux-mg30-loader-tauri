import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MG30Engine,
  MIDI_PORT_QUERY_TIMEOUT_MS,
  MIDI_WRITE_TIMEOUT_MS,
} from "$lib/mg30/core/midi-engine";

const midi = vi.hoisted(() => ({
  list: vi.fn(),
  connect: vi.fn(),
  send: vi.fn(),
}));
vi.mock("$lib/api", () => ({ api: { midi } }));

function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe("native MIDI engine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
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
    vi.useRealTimers();
  });

  it("connects when an MG-30 output is present and notifies the caller", async () => {
    const engine = new MG30Engine();
    const onStateChange = vi.fn();

    await engine.setup(onStateChange);

    expect(engine.isConnected).toBe(true);
    expect(midi.connect).toHaveBeenCalledWith("MG-30");
    expect(onStateChange).toHaveBeenCalledTimes(1);
    engine.destroy();
  });

  it("disconnects and notifies when polling no longer finds the device", async () => {
    midi.list
      .mockResolvedValueOnce({ inputs: [], outputs: ["MG-30"] })
      .mockResolvedValueOnce({ inputs: [], outputs: [] });
    const engine = new MG30Engine();
    const onStateChange = vi.fn();
    await engine.setup(onStateChange);

    await vi.advanceTimersByTimeAsync(2000);

    expect(engine.isConnected).toBe(false);
    expect(onStateChange).toHaveBeenCalledTimes(2);
    engine.destroy();
  });

  it("clamps and rounds control changes and sends SysEx only when connected", async () => {
    const engine = new MG30Engine();
    await engine.setup(vi.fn());

    engine.sendCC(12, 200.6);
    engine.sendCC(13, -2);
    await engine.sendSysEx([0xf0, 0xf7]);

    expect(midi.send).toHaveBeenNthCalledWith(1, [0xb0, 12, 127]);
    expect(midi.send).toHaveBeenNthCalledWith(2, [0xb0, 13, 0]);
    expect(midi.send).toHaveBeenNthCalledWith(3, [0xf0, 0xf7]);
    engine.destroy();
  });

  it("does not send control changes while disconnected", () => {
    const engine = new MG30Engine();

    engine.sendCC(12, 64);

    expect(midi.send).not.toHaveBeenCalled();
    engine.destroy();
  });

  it("gives up on a stalled port query so the shell can settle", async () => {
    midi.list.mockReturnValue(never());
    const engine = new MG30Engine();
    const onStateChange = vi.fn();

    const setup = engine.setup(onStateChange);
    const settled = vi.fn();
    void setup.then(settled);

    await vi.advanceTimersByTimeAsync(MIDI_PORT_QUERY_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    await setup;

    expect(settled).toHaveBeenCalledOnce();
    expect(engine.isConnected).toBe(false);
    engine.destroy();
  });

  it("rejects a stalled SysEx write instead of hanging the load", async () => {
    const engine = new MG30Engine();
    await engine.setup(() => undefined);
    expect(engine.isConnected).toBe(true);

    midi.send.mockReturnValue(never());
    const write = engine.sendSysEx([0xf0, 0x7d]);
    const assertion = expect(write).rejects.toThrow(/No response from the MG-30/);

    await vi.advanceTimersByTimeAsync(MIDI_WRITE_TIMEOUT_MS);
    await assertion;

    engine.destroy();
  });

  it("does not raise unhandled failures for live control changes", async () => {
    const engine = new MG30Engine();
    await engine.setup(() => undefined);

    midi.send.mockRejectedValue(new Error("port gone"));
    expect(() => engine.sendCC(7, 10)).not.toThrow();
    await Promise.resolve();

    engine.destroy();
  });
});
