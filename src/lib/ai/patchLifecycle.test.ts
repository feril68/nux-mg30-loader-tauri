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
    loadPresetToDevice: vi.fn(),
    markExternalConfigUpdate: vi.fn(),
    setActiveAdditionalInfo: vi.fn(),
    notify: vi.fn(),
  },
  saveAdditionalInfo: vi.fn(),
  saveGeneratedJsonOutput: vi.fn(),
  repository: {
    presets: [] as { id: string; name: string; config: unknown; updatedAt: number }[],
    persist: vi.fn(),
  },
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
vi.mock("$lib/ai/storage", () => ({
  saveAdditionalInfo: mocks.saveAdditionalInfo,
  saveGeneratedJsonOutput: mocks.saveGeneratedJsonOutput,
}));
vi.mock("$lib/mg30/presetRepository.svelte", () => ({
  presetRepository: mocks.repository,
}));

describe("AI patch lifecycle", () => {
  beforeEach(() => {
    mocks.store.isConnected = false;
    mocks.store.appState = "ready";
    mocks.store.notify.mockClear();
    mocks.store.loadPresetToDevice.mockReset();
    mocks.store.loadPresetToDevice.mockResolvedValue(true);
    mocks.store.markExternalConfigUpdate.mockClear();
    mocks.saveAdditionalInfo.mockClear();
    mocks.saveGeneratedJsonOutput.mockClear();
    mocks.repository.presets = [];
    mocks.repository.persist.mockReset();
    mocks.repository.persist.mockImplementation(async (next: typeof mocks.repository.presets) => {
      mocks.repository.presets = next;
      return { ok: true };
    });
  });

  it("persists notes, generated JSON, and a preset without injecting notes into its config", async () => {
    const result = await persistGeneratedPatch("Generated", {
      config: DEFAULT_MG30_CONFIG,
      additionalInfo: "  AI notes  ",
    });

    // The patch definition must not carry the notes any more.
    expect(JSON.parse(result.formattedJson)).toEqual(DEFAULT_MG30_CONFIG);
    expect(result.formattedJson).not.toContain("additionalInfo");
    expect(mocks.saveAdditionalInfo).toHaveBeenCalledWith("AI notes");
    expect(mocks.saveGeneratedJsonOutput).toHaveBeenCalledWith(result.formattedJson);
    expect(mocks.repository.persist).toHaveBeenCalledWith([
      expect.objectContaining({ name: "Generated", additionalInfo: "AI notes" }),
    ]);
    expect(result.savedPresets).toHaveLength(1);
    expect(result.warning).toBeUndefined();
    expect(mocks.store.markExternalConfigUpdate).toHaveBeenCalledOnce();
  });

  it("saves offline without trying to load a device", async () => {
    await expect(loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Offline preset")).resolves.toBe(
      "saved-offline",
    );
    expect(mocks.store.appState).toBe("ready");
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "info",
      expect.stringContaining("Connect the MG-30"),
    );
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();
  });

  it("loads connected patches with workflow-specific timing and error text", async () => {
    mocks.store.isConnected = true;

    await expect(loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Live preset")).resolves.toBe("loaded");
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

    await expect(loadGeneratedPatch(DEFAULT_MG30_CONFIG, "Failed preset")).resolves.toBe("failed");
    expect(mocks.store.appState).toBe("ready");
  });

  it("does not revert when there is no backup and persists offline reverts", async () => {
    await expect(revertPreviousAiConfig(null, "Old patch")).resolves.toEqual({
      ok: false,
    });
    expect(mocks.saveGeneratedJsonOutput).not.toHaveBeenCalled();

    const result = await revertPreviousAiConfig(DEFAULT_MG30_CONFIG, "Old patch");
    expect(result.ok).toBe(true);
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "info",
      "Reverted the editor to the previous patch",
    );
    expect(mocks.saveGeneratedJsonOutput).toHaveBeenCalledWith(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 2),
    );
  });
});
