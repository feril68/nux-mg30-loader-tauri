import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIDI_TIMING } from "$lib/mg30/core/sysex";
import { MG30ConfigLoader, type ConfigLoaderCallbacks } from "$lib/mg30/configLoader";
import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

function createConfig(): MG30FullConfig {
  return {
    wah: {},
    noiseGate: {},
    compressor: {},
    efx: {},
    amp: {},
    ir: {},
    eq: {},
    mod: {},
    delay: {},
    reverb: {},
  };
}

describe("MG30ConfigLoader", () => {
  let events: string[];
  let connected: boolean;
  let callbacks: ConfigLoaderCallbacks;
  let loader: MG30ConfigLoader;

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    events = [];
    connected = true;
    callbacks = {
      isConnected: () => connected,
      wait: vi.fn(async (ms: number) => {
        events.push(`wait:${ms}`);
      }),
      setBlockModel: vi.fn((block: EffectBlock, model: string, source?: EffectBlock) => {
        events.push(`model:${block}:${model}:${source ?? block}`);
      }),
      setParam: vi.fn(
        (block: EffectBlock, _model: string, param: string, value: number | string) => {
          events.push(`param:${block}:${param}:${value}`);
        },
      ),
      applySwapActivation: vi.fn(async (block) => {
        events.push(`swap:${block}`);
      }),
      applyConfiguredChainOrder: vi.fn(async () => {
        events.push("chain");
      }),
    };
    loader = new MG30ConfigLoader(callbacks);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("applies blocks and parameters in device order, then applies the chain", async () => {
    const config = createConfig();
    config.noiseGate = { name: "noiseGate", parameter: { sens: 30 } };
    config.amp = { name: "starlift", parameter: { bass: 40 } };
    config.ir = {
      cabinetName: "jz120",
      micConfig: { irMicType: "u87", irMicPosition: "edge" },
      cabinetParameter: { lowCut: 80 },
    };

    await loader.load(config);

    expect(events.filter((event) => event.startsWith("model:"))).toEqual([
      "model:noiseGate:noiseGate:noiseGate",
      "model:amp:starlift:amp",
      "model:ir:jz120:ir",
    ]);
    expect(events).toContain("param:noiseGate:sens:30");
    expect(events).toContain("param:amp:bass:40");
    expect(events).toEqual(
      expect.arrayContaining([
        "param:ir:irMicType:u87",
        "param:ir:irMicPosition:edge",
        "param:ir:lowCut:80",
      ]),
    );
    expect(events.at(-1)).toBe("chain");
    // No wait may exceed the model settle: the per-block gap is gone.
    const waits = vi.mocked(callbacks.wait).mock.calls.map(([ms]) => ms);
    expect(Math.max(...waits)).toBeLessThanOrEqual(MIDI_TIMING.blockModelDelayMs);
  });

  it("waits less between knobs than after a model switch", async () => {
    const config = createConfig();
    config.amp = { name: "starlift", parameter: { bass: 40, middle: 50 } };

    await loader.load(config);

    const waits = vi.mocked(callbacks.wait).mock.calls.map(([ms]) => ms);
    expect(waits).toContain(MIDI_TIMING.blockModelDelayMs);
    expect(waits).toContain(MIDI_TIMING.blockParamDelayMs);
    expect(MIDI_TIMING.blockParamDelayMs).toBeLessThan(MIDI_TIMING.blockModelDelayMs);
  });

  it("keeps a full patch inside the load-time budget", async () => {
    // A realistic patch: nine blocks, thirty-five knob writes.
    const config = createConfig();
    const blocks: EffectBlock[] = [
      "noiseGate",
      "compressor",
      "efx",
      "amp",
      "eq",
      "mod",
      "delay",
      "reverb",
    ];
    for (const block of blocks) {
      config[block] = {
        name: `${block}Model`,
        parameter: { a: 1, b: 2, c: 3, d: 4 },
      };
    }
    config.ir = {
      cabinetName: "jz120",
      micConfig: { irMicType: "u87", irMicPosition: "edge" },
      cabinetParameter: { lowCut: 80 },
    };

    await loader.load(config);

    const total = vi.mocked(callbacks.wait).mock.calls.reduce((sum, [ms]) => sum + ms, 0);

    // Guards against a slow default creeping back in: the CC sends alone used to
    // spend 200 ms each, which put this patch around 8 s of pure waiting.
    expect(total).toBeLessThan(4000);
  });

  it("applies chain order first when swaps are enabled and skips a duplicate target model", async () => {
    const config = createConfig();
    config.compressor = { isSwap: true, name: "rcBoost" };
    config.efx = { name: "rcBoost" };

    await loader.load(config);

    expect(events[0]).toBe("chain");
    expect(events).toContain("swap:compressor");
    expect(events).toContain("model:compressor:rcBoost:efx");
    expect(events.some((event) => event.startsWith("model:efx:"))).toBe(false);
    expect(callbacks.applyConfiguredChainOrder).toHaveBeenCalledTimes(1);
  });

  it("does not send commands when disconnected at start", async () => {
    connected = false;
    await loader.load(createConfig());

    expect(events).toEqual([]);
    expect(callbacks.setBlockModel).not.toHaveBeenCalled();
    expect(callbacks.applyConfiguredChainOrder).not.toHaveBeenCalled();
  });

  it("stops applying blocks when the device disconnects between commands", async () => {
    const config = createConfig();
    config.noiseGate = { name: "noiseGate", parameter: { sens: 20 } };
    config.amp = { name: "starlift" };
    callbacks.wait = vi.fn(async () => {
      connected = false;
    });

    await loader.load(config);

    expect(events).toContain("model:noiseGate:noiseGate:noiseGate");
    expect(callbacks.setBlockModel).toHaveBeenCalledTimes(1);
    expect(callbacks.applyConfiguredChainOrder).not.toHaveBeenCalled();
  });
});
