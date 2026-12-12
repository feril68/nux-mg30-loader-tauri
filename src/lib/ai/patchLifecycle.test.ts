import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  loadGeneratedPatch,
  persistGeneratedPatch,
  revertPreviousAiConfig,
} from "$lib/ai/patchLifecycle";

const mocks = vi.hoisted(() => ({
  store: {
    isConnected: false,
    appState: "ready" as "ready" | "loading",
    status: "",
    loadPresetToDevice: vi.fn(),
    markExternalConfigUpdate: vi.fn(),
  },
  saveAdditionalInfo: vi.fn(),
  saveGeneratedJsonOutput: vi.fn(),
  savePresetToLibrary: vi.fn(() => []),
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
vi.mock("$lib/ai/storage", () => ({
  saveAdditionalInfo: mocks.saveAdditionalInfo,
  saveGeneratedJsonOutput: mocks.saveGeneratedJsonOutput,
}));
vi.mock("$lib/mg30/presetLibrary", () => ({
  savePresetToLibrary: mocks.savePresetToLibrary,
}));

describe("AI patch lifecycle", () => {
  beforeEach(() => {
    mocks.store.isConnected = false;
    mocks.store.appState = "ready";
    mocks.store.status = "";
    mocks.store.loadPresetToDevice.mockReset();
    mocks.store.loadPresetToDevice.mockResolvedValue(true);
    mocks.store.markExternalConfigUpdate.mockClear();
    mocks.saveAdditionalInfo.mockClear();
    mocks.saveGeneratedJsonOutput.mockClear();
    mocks.savePresetToLibrary.mockClear();
    mocks.savePresetToLibrary.mockReturnValue([]);
  });

  it("persists notes, generated JSON, and a preset without injecting notes into its config", () => {
    const result = persistGeneratedPatch("Generated", {
      config: DEFAULT_MG30_CONFIG,
      additionalInfo: "  AI notes  ",
    });

    expect(JSON.parse(result.formattedJson)).toMatchObject({
      ...DEFAULT_MG30_CONFIG,
      additionalInfo: "AI notes",
    });
    expect(mocks.saveAdditionalInfo).toHaveBeenCalledWith("AI notes");
    expect(mocks.saveGeneratedJsonOutput).toHaveBeenCalledWith(
      result.formattedJson,
    );
    expect(mocks.savePresetToLibrary).toHaveBeenCalledWith(
      "Generated",
      DEFAULT_MG30_CONFIG,
      "AI notes",
    );
    expect(mocks.store.markExternalConfigUpdate).toHaveBeenCalledOnce();
  });

  it("saves offline without trying to load a device", async () => {
    await expect(
      loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Offline preset"),
    ).resolves.toBe("saved-offline");
    expect(mocks.store.appState).toBe("ready");
    expect(mocks.store.status).toContain("Connect MG-30");
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();
  });

  it("loads connected patches with workflow-specific timing and error text", async () => {
    mocks.store.isConnected = true;

    await expect(
      loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Live preset"),
    ).resolves.toBe("loaded");
    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(
      DEFAULT_MG30_CONFIG,
      "Live preset",
      expect.objectContaining({
        postResetDelayMs: 0,
        completionDelayMs: 1200,
      }),
    );
  });

  it("reports load failure and restores the ready state", async () => {
    mocks.store.isConnected = true;
    mocks.store.loadPresetToDevice.mockResolvedValue(false);

    await expect(
      loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Failed preset"),
    ).resolves.toBe("failed");
    expect(mocks.store.appState).toBe("ready");
  });

  it("does not revert when there is no backup and persists offline reverts", async () => {
    await expect(revertPreviousAiConfig(null, "Old patch")).resolves.toEqual({
      ok: false,
    });
    expect(mocks.saveGeneratedJsonOutput).not.toHaveBeenCalled();

    const result = await revertPreviousAiConfig(
      DEFAULT_MG30_CONFIG,
      "Old patch",
    );
    expect(result.ok).toBe(true);
    expect(mocks.store.status).toBe("↩ Reverted editor to previous patch");
    expect(mocks.saveGeneratedJsonOutput).toHaveBeenCalledWith(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 2),
    );
  });
});
