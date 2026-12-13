import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { mg30Store } from "$lib/mg30/mg30State.svelte";

const mocks = vi.hoisted(() => ({
  controller: {
    isConnected: false,
    init: vi.fn(),
    loadConfig: vi.fn(),
    setBlockModel: vi.fn(),
    setParam: vi.fn(),
    resetAllBlocksToBypass: vi.fn(),
    focusBlock: vi.fn(),
    resetBlockFocus: vi.fn(),
  },
  saveGeneratedJsonOutput: vi.fn(),
}));

vi.mock("./MG30Controller", () => ({
  MG30Controller: class {
    get isConnected() {
      return mocks.controller.isConnected;
    }
    init(...args: unknown[]) {
      return mocks.controller.init(...args);
    }
    loadConfig(...args: unknown[]) {
      return mocks.controller.loadConfig(...args);
    }
    setBlockModel(...args: unknown[]) {
      return mocks.controller.setBlockModel(...args);
    }
    setParam(...args: unknown[]) {
      return mocks.controller.setParam(...args);
    }
    resetAllBlocksToBypass(...args: unknown[]) {
      return mocks.controller.resetAllBlocksToBypass(...args);
    }
    focusBlock(...args: unknown[]) {
      mocks.controller.focusBlock(...args);
    }
    resetBlockFocus() {
      mocks.controller.resetBlockFocus();
    }
  },
}));

vi.mock("$lib/ai/storage", () => ({
  saveGeneratedJsonOutput: mocks.saveGeneratedJsonOutput,
}));

describe("MG-30 application state", () => {
  beforeEach(() => {
    mg30Store.appState = "ready";
    mg30Store.dismissActivity();
    mg30Store.connection = "disconnected";
    mg30Store.liveCCEnabled = false;
    mg30Store.isResettingBypass = false;
    mg30Store.activeConfig = null;
    mg30Store.activePresetName = "starlift-clean";
    mocks.controller.isConnected = false;
    mocks.controller.init.mockReset();
    mocks.controller.loadConfig.mockReset();
    mocks.controller.setBlockModel.mockReset();
    mocks.controller.setParam.mockReset();
    mocks.controller.resetAllBlocksToBypass.mockReset();
    mocks.controller.focusBlock.mockReset();
    mocks.controller.resetBlockFocus.mockReset();
    mocks.controller.resetAllBlocksToBypass.mockResolvedValue(undefined);
    mocks.saveGeneratedJsonOutput.mockClear();
  });

  it("saves a cloned active preset and persists formatted JSON", () => {
    mg30Store.setActivePreset(DEFAULT_MG30_CONFIG, "  Clean tone  ");

    expect(mg30Store.activePresetName).toBe("Clean tone");
    expect(mg30Store.activeConfig).toEqual(DEFAULT_MG30_CONFIG);
    expect(mg30Store.activeConfig).not.toBe(DEFAULT_MG30_CONFIG);
    expect(mocks.saveGeneratedJsonOutput).toHaveBeenCalledWith(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 2),
    );
  });

  it("updates connection state during initialization", async () => {
    mocks.controller.init.mockImplementation(async (onChange: () => void) => {
      mocks.controller.isConnected = true;
      onChange();
    });

    await mg30Store.init();

    expect(mg30Store.isConnected).toBe(true);
    expect(mg30Store.connection).toBe("connected");
    expect(mg30Store.appState).toBe("ready");
  });

  it("does not load a preset when disconnected", async () => {
    await expect(mg30Store.loadPresetToDevice(DEFAULT_MG30_CONFIG, "Offline")).resolves.toBe(false);
    expect(mocks.controller.loadConfig).not.toHaveBeenCalled();
  });

  it("sends live control changes only after a successful device load", async () => {
    mg30Store.connection = "connected";
    mg30Store.setBlockModel("amp", "starlift");
    mg30Store.setBlockParam("amp", "starlift", "bass", 60);
    expect(mocks.controller.setBlockModel).not.toHaveBeenCalled();
    expect(mocks.controller.setParam).not.toHaveBeenCalled();

    await mg30Store.loadPresetToDevice(DEFAULT_MG30_CONFIG, "Loaded", {
      postResetDelayMs: 0,
      completionDelayMs: 0,
    });
    expect(mg30Store.liveCCEnabled).toBe(true);

    mg30Store.setBlockModel("amp", "starlift");
    mg30Store.setBlockParam("amp", "starlift", "bass", 60);
    expect(mocks.controller.setBlockModel).toHaveBeenCalledWith("amp", "starlift", "amp", false);
    expect(mocks.controller.setParam).toHaveBeenCalledWith("amp", "starlift", "bass", 60, "amp");
  });

  it("arms, cancels, and ends a cancellable operation", () => {
    mg30Store.appState = "loading";

    const operation = mg30Store.beginOperation("Generating a patch");
    expect(mg30Store.activeOperation?.id).toBe(operation.id);
    expect(operation.cancelled).toBe(false);

    expect(mg30Store.cancelActiveOperation()).toBe(true);
    expect(operation.cancelled).toBe(true);
    expect(mg30Store.activeOperation).toBeNull();
    expect(mg30Store.appState).toBe("ready");
    expect(mg30Store.activity).toMatchObject({ kind: "info" });
    expect(mg30Store.activity?.text).toContain("Cancelled");

    // Ending an operation that was already cancelled is harmless.
    mg30Store.endOperation(operation);
    expect(mg30Store.activeOperation).toBeNull();
    expect(mg30Store.cancelActiveOperation()).toBe(false);
  });

  it("ignores a stale operation when a newer one is running", () => {
    const first = mg30Store.beginOperation("First");
    const second = mg30Store.beginOperation("Second");

    mg30Store.endOperation(first);

    expect(mg30Store.activeOperation?.id).toBe(second.id);
  });

  it("resets bypass, loads a connected preset, and restores ready state", async () => {
    mg30Store.connection = "connected";

    await expect(
      mg30Store.loadPresetToDevice(DEFAULT_MG30_CONFIG, "Connected", {
        postResetDelayMs: 0,
        completionDelayMs: 0,
      }),
    ).resolves.toBe(true);

    expect(mocks.controller.resetAllBlocksToBypass).toHaveBeenCalledTimes(1);
    expect(mocks.controller.loadConfig).toHaveBeenCalledWith(DEFAULT_MG30_CONFIG);
    expect(mg30Store.activePresetName).toBe("Connected");
    expect(mg30Store.appState).toBe("ready");
    expect(mg30Store.isResettingBypass).toBe(false);
    expect(mg30Store.liveCCEnabled).toBe(true);
  });

  it("reports device-load failures and always clears the bypass reset state", async () => {
    mg30Store.connection = "connected";
    mg30Store.liveCCEnabled = true;
    mocks.controller.resetAllBlocksToBypass.mockRejectedValue(new Error("MIDI unavailable"));

    await expect(
      mg30Store.loadPresetToDevice(DEFAULT_MG30_CONFIG, "Broken", {
        postResetDelayMs: 0,
        completionDelayMs: 0,
      }),
    ).resolves.toBe(false);

    expect(mg30Store.appState).toBe("ready");
    expect(mg30Store.activity).toMatchObject({ kind: "error" });
    expect(mg30Store.activity?.text).toContain("MIDI unavailable");
    expect(mg30Store.isResettingBypass).toBe(false);
    expect(mg30Store.liveCCEnabled).toBe(false);
  });

  it("syncs history changes without resetting bypass and preserves live CC", async () => {
    mg30Store.connection = "connected";
    mg30Store.liveCCEnabled = true;
    mocks.controller.loadConfig.mockResolvedValue(undefined);

    await expect(mg30Store.syncConfigToDevice(DEFAULT_MG30_CONFIG)).resolves.toBe(true);

    expect(mocks.controller.resetAllBlocksToBypass).not.toHaveBeenCalled();
    expect(mocks.controller.loadConfig).toHaveBeenCalledWith(DEFAULT_MG30_CONFIG);
    expect(mg30Store.appState).toBe("ready");
    expect(mg30Store.liveCCEnabled).toBe(true);
  });

  it("disables live CC and reports failures when history sync fails", async () => {
    mg30Store.connection = "connected";
    mg30Store.liveCCEnabled = true;
    mocks.controller.loadConfig.mockRejectedValue(new Error("MIDI unavailable"));

    await expect(mg30Store.syncConfigToDevice(DEFAULT_MG30_CONFIG)).resolves.toBe(false);

    expect(mg30Store.appState).toBe("ready");
    expect(mg30Store.liveCCEnabled).toBe(false);
    expect(mg30Store.activity?.text).toContain("MIDI unavailable");
  });

  it("mirrors the edited block on the pedal only while live CC is on", () => {
    mg30Store.connection = "connected";
    mg30Store.liveCCEnabled = false;

    mg30Store.focusBlockOnDevice("amp");
    expect(mocks.controller.focusBlock).not.toHaveBeenCalled();

    mg30Store.liveCCEnabled = true;
    mg30Store.focusBlockOnDevice("amp");
    expect(mocks.controller.focusBlock).toHaveBeenCalledWith("amp");

    mg30Store.connection = "disconnected";
    mocks.controller.focusBlock.mockClear();
    mg30Store.focusBlockOnDevice("delay");
    expect(mocks.controller.focusBlock).not.toHaveBeenCalled();
  });

  it("forgets the focused block when the pedal goes away", async () => {
    mocks.controller.isConnected = false;
    mg30Store.connection = "searching";

    await mg30Store.init();

    expect(mg30Store.connection).toBe("disconnected");
    expect(mocks.controller.resetBlockFocus).toHaveBeenCalled();
  });
});
