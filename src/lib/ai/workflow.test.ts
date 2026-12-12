import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import {
  runAiGenerateAndLoadWorkflow,
  validateAiWorkflowInput,
  type RunAiWorkflowParams,
} from "$lib/ai/workflow";

const mocks = vi.hoisted(() => ({
  store: {
    appState: "ready" as "ready" | "loading",
    isConnected: true,
    notify: vi.fn(),
    beginOperation: vi.fn(),
    endOperation: vi.fn(),
  },
  generateConfig: vi.fn(),
  refineConfig: vi.fn(),
  persistGeneratedPatch: vi.fn(),
  loadGeneratedPatch: vi.fn(),
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
vi.mock("$lib/ai/generator", () => ({
  useOllama: () => ({
    generateConfig: mocks.generateConfig,
    refineConfig: mocks.refineConfig,
  }),
}));
vi.mock("$lib/ai/patchLifecycle", () => ({
  persistGeneratedPatch: mocks.persistGeneratedPatch,
  loadGeneratedPatch: mocks.loadGeneratedPatch,
  revertPreviousAiConfig: vi.fn(),
}));

function createParams(overrides: Partial<RunAiWorkflowParams> = {}): RunAiWorkflowParams {
  return {
    mode: "create",
    settings: {
      provider: "ollama",
      geminiApiKey: "",
      geminiModel: "",
      ollamaModel: "local",
    },
    createInput: {
      songName: " Song ",
      artistName: " Artist ",
      instrumentName: " Guitar ",
      additionalInfo: " Details ",
    },
    refineInput: {
      parsedBaseConfig: null,
      refinementPrompt: "",
      basePresetLabel: "Base",
    },
    ...overrides,
  };
}

describe("AI generation workflow", () => {
  beforeEach(() => {
    mocks.store.appState = "ready";
    mocks.store.isConnected = true;
    mocks.store.notify.mockClear();
    mocks.store.beginOperation.mockReset();
    mocks.store.endOperation.mockReset();
    mocks.store.beginOperation.mockReturnValue({
      id: 1,
      label: "Generating a patch",
      cancelled: false,
    });
    mocks.generateConfig.mockReset();
    mocks.refineConfig.mockReset();
    mocks.persistGeneratedPatch.mockReset();
    mocks.loadGeneratedPatch.mockReset();
    mocks.generateConfig.mockResolvedValue({
      config: DEFAULT_MG30_CONFIG,
      additionalInfo: "AI notes",
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });
    mocks.refineConfig.mockResolvedValue({
      config: DEFAULT_MG30_CONFIG,
      additionalInfo: "Refined notes",
    });
    mocks.persistGeneratedPatch.mockReturnValue({
      formattedJson: '{"amp":{}}',
      savedPresets: [{ id: "preset-1" }],
    });
    mocks.loadGeneratedPatch.mockImplementation(async () => {
      mocks.store.appState = "ready";
      return "loaded";
    });
  });

  it("validates missing credentials and required create inputs", () => {
    const params = createParams({
      settings: {
        provider: "gemini",
        geminiApiKey: " ",
        geminiModel: "model",
        ollamaModel: "local",
      },
    });

    expect(validateAiWorkflowInput(params)).toEqual({
      kind: "warning",
      text: "A Gemini API key is required",
    });
    expect(mocks.store.notify).not.toHaveBeenCalled();
  });

  it("trims create inputs, persists the patch, and returns form reset state", async () => {
    const params = createParams();
    const result = await runAiGenerateAndLoadWorkflow(params);

    expect(mocks.generateConfig).toHaveBeenCalledWith(
      "Song",
      "Artist",
      "Guitar",
      "Details",
      params.settings,
    );
    expect(mocks.persistGeneratedPatch).toHaveBeenCalledWith(
      "Artist - Song (Guitar)",
      expect.objectContaining({ config: DEFAULT_MG30_CONFIG }),
    );
    expect(result).toMatchObject({
      ok: true,
      savedPresets: [{ id: "preset-1" }],
      resetCreateForm: true,
      resetRefinePrompt: false,
    });
    expect(mocks.store.appState).toBe("ready");
  });

  it("backs up refine input and returns generated base JSON when loading fails", async () => {
    const baseConfig = structuredClone(DEFAULT_MG30_CONFIG);
    const params = createParams({
      mode: "refine",
      refineInput: {
        parsedBaseConfig: baseConfig,
        refinementPrompt: " More chorus ",
        basePresetLabel: "Base preset",
      },
    });
    mocks.loadGeneratedPatch.mockResolvedValue("failed");

    const result = await runAiGenerateAndLoadWorkflow(params);

    expect(mocks.refineConfig).toHaveBeenCalledWith(baseConfig, "More chorus", params.settings);
    expect(result.ok).toBe(false);
    expect(result.previousConfigBackup).toEqual(baseConfig);
    expect(result.previousConfigBackup).not.toBe(baseConfig);
    expect(result.nextBasePresetLabel).toBe("Base preset (Refined)");
    expect(result.nextBaseConfigJson).toBe('{"amp":{}}');
  });

  it("does not start a second workflow while loading", async () => {
    mocks.store.appState = "loading";

    await expect(runAiGenerateAndLoadWorkflow(createParams())).resolves.toEqual({ ok: false });
    expect(mocks.generateConfig).not.toHaveBeenCalled();
  });

  it("surfaces provider errors and restores the ready state", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.generateConfig.mockRejectedValue(new Error("provider unavailable"));

    await expect(runAiGenerateAndLoadWorkflow(createParams())).resolves.toEqual({ ok: false });
    expect(mocks.store.appState).toBe("ready");
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "error",
      expect.stringContaining("provider unavailable"),
    );
    expect(mocks.store.endOperation).toHaveBeenCalledOnce();
  });

  it("ignores a generated patch when the user cancels meanwhile", async () => {
    const operation = { id: 1, label: "Generating a patch", cancelled: false };
    mocks.store.beginOperation.mockReturnValue(operation);
    mocks.generateConfig.mockImplementation(async () => {
      // The user hits CANCEL while the provider is still thinking.
      operation.cancelled = true;
      return { config: DEFAULT_MG30_CONFIG, additionalInfo: "late notes" };
    });

    await expect(runAiGenerateAndLoadWorkflow(createParams())).resolves.toEqual({ ok: false });

    expect(mocks.persistGeneratedPatch).not.toHaveBeenCalled();
    expect(mocks.loadGeneratedPatch).not.toHaveBeenCalled();
    expect(mocks.store.notify).not.toHaveBeenCalledWith("error", expect.stringContaining("Failed"));
    expect(mocks.store.appState).toBe("ready");
    expect(mocks.store.endOperation).toHaveBeenCalledOnce();
  });

  it("releases the busy state after a successful run", async () => {
    mocks.loadGeneratedPatch.mockImplementation(async () => "loaded");

    const result = await runAiGenerateAndLoadWorkflow(createParams());

    expect(result.ok).toBe(true);
    expect(mocks.store.appState).toBe("ready");
    expect(mocks.store.endOperation).toHaveBeenCalledOnce();
  });
});
