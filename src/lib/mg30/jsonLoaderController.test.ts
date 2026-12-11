import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { JsonLoaderController } from "$lib/mg30/jsonLoaderController.svelte";

const mocks = vi.hoisted(() => ({
  store: {
    activeConfig: null as object | null,
    activePresetName: "Current",
    appState: "ready",
    isConnected: true,
    isResettingBypass: false,
    status: "",
    setActivePreset: vi.fn(),
    setBlockModel: vi.fn(),
    setBlockParam: vi.fn(),
    loadPresetToDevice: vi.fn(),
  },
  loadGeneratedJsonOutput: vi.fn(() => ""),
  saveAdditionalInfo: vi.fn(),
  saveGeneratedJsonOutput: vi.fn(),
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
vi.mock("$lib/ai/storage", () => ({
  loadGeneratedJsonOutput: mocks.loadGeneratedJsonOutput,
  saveAdditionalInfo: mocks.saveAdditionalInfo,
  saveGeneratedJsonOutput: mocks.saveGeneratedJsonOutput,
}));

describe("JSON loader controller", () => {
  beforeEach(() => {
    mocks.store.activeConfig = null;
    mocks.store.activePresetName = "Current";
    mocks.store.appState = "ready";
    mocks.store.isConnected = true;
    mocks.store.status = "";
    mocks.store.setActivePreset.mockClear();
    mocks.store.setBlockModel.mockClear();
    mocks.store.setBlockParam.mockClear();
    mocks.store.loadPresetToDevice.mockClear();
    mocks.loadGeneratedJsonOutput.mockReturnValue("");
    mocks.saveAdditionalInfo.mockClear();
    mocks.saveGeneratedJsonOutput.mockClear();
  });

  it("initializes with valid JSON and disables loading for invalid JSON", () => {
    const controller = new JsonLoaderController();

    expect(controller.warningState.message).toBeNull();
    expect(controller.warningState.parsedConfig).toEqual(DEFAULT_MG30_CONFIG);
    expect(controller.canLoadToDevice).toBe(true);

    controller.jsonText = "{";
    expect(controller.warningState.level).toBe("error");
    expect(controller.canLoadToDevice).toBe(false);
  });

  it("formats a valid pasted config, establishes a baseline, and prevents native paste", () => {
    const controller = new JsonLoaderController();
    controller.presets.selectedPresetId = "old-selection";
    const event = {
      clipboardData: {
        getData: () => JSON.stringify(DEFAULT_MG30_CONFIG),
      },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;

    controller.handlePaste(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(controller.presets.selectedPresetId).toBe("");
    expect(controller.jsonText).toBe(
      JSON.stringify(DEFAULT_MG30_CONFIG, null, 4),
    );
    expect(controller.isModifiedFromBaseline).toBe(false);
  });

  it("supports editor shortcuts for undo, redo, formatting, and baseline reset", () => {
    const controller = new JsonLoaderController();
    const originalJson = controller.jsonText;
    const nextJson = JSON.stringify({ ...DEFAULT_MG30_CONFIG, presetName: "Edit" });
    controller.setJsonWithHistory(nextJson);

    const undoEvent = {
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      key: "z",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    controller.handleEditorKeydown(undoEvent);
    expect(undoEvent.preventDefault).toHaveBeenCalledOnce();
    expect(controller.jsonText).toBe(originalJson);

    controller.handleEditorKeydown({
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      key: "y",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent);
    expect(JSON.parse(controller.jsonText)).toEqual({
      ...DEFAULT_MG30_CONFIG,
      presetName: "Edit",
    });

    const compactJson = JSON.stringify(DEFAULT_MG30_CONFIG);
    controller.jsonText = compactJson;
    controller.handleEditorKeydown({
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
      key: "f",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent);
    expect(JSON.parse(controller.jsonText)).toEqual(DEFAULT_MG30_CONFIG);
    expect(controller.jsonText).not.toBe(compactJson);

    controller.resetToPresetBaseline();
    expect(JSON.parse(controller.jsonText)).toEqual(DEFAULT_MG30_CONFIG);
    expect(mocks.store.status).toContain("Reset");
  });

  it("updates JSON and sends the matching live parameter change", () => {
    const controller = new JsonLoaderController();

    controller.changeBlockParam("amp", "bass", 67);

    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(67);
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "amp",
      "starlift",
      "bass",
      67,
      "amp",
    );
    expect(controller.canUndo).toBe(true);
  });

  it("saves extracted notes and reports paste status", () => {
    const controller = new JsonLoaderController();
    const event = {
      clipboardData: {
        getData: () =>
          `Notes\n\`\`\`json\n${JSON.stringify({
            ...DEFAULT_MG30_CONFIG,
            presetName: "Pasted preset",
            additionalInfo: "AI notes",
          })}\n\`\`\``,
      },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;

    controller.handlePaste(event);

    expect(controller.presets.presetNameInput).toBe("Pasted preset");
    expect(mocks.saveAdditionalInfo).toHaveBeenCalledWith(
      "Notes\n\nAI notes",
    );
    expect(mocks.store.status).toContain("saved tone reasoning");
    expect(controller.warningState.parsedConfig).not.toHaveProperty(
      "additionalInfo",
    );
  });

  it("applies model, swap, chain, and IR mic edits to JSON and live controls", () => {
    const controller = new JsonLoaderController();
    controller.changeBlockModel("compressor", "kComp");

    expect(controller.warningState.parsedConfig?.compressor).toMatchObject({
      name: "kComp",
      parameter: { sustain: 50, level: 50, clipping: 50 },
    });
    expect(mocks.store.setBlockModel).toHaveBeenCalledWith(
      "compressor",
      "kComp",
      "compressor",
    );

    controller.jsonText = JSON.stringify({
      ...DEFAULT_MG30_CONFIG,
      ir: {
        cabinetName: "jz120",
        micConfig: { irMicType: "u87", irMicPosition: "edge" },
        cabinetParameter: { levelIr: 0 },
      },
    });
    controller.changeBlockModel("ir", "dr112");
    expect(mocks.store.setBlockModel).toHaveBeenCalledWith("ir", "dr112", "ir");
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "irMicType",
      "u87",
      "ir",
    );
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "irMicPosition",
      "edge",
      "ir",
    );

    controller.changeIrMic("irMicPosition", "middle");
    expect(controller.warningState.parsedConfig?.ir?.micConfig?.irMicPosition).toBe(
      "middle",
    );
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "irMicPosition",
      "middle",
      "ir",
    );
    controller.changeBlockParam("ir", "lowCut", 120);
    expect(controller.warningState.parsedConfig?.ir?.cabinetParameter?.lowCut).toBe(
      120,
    );
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "lowCut",
      120,
      "ir",
    );

    controller.toggleSwap("compressor", true);
    controller.reorderChain("reverb", "noiseGate");
    expect(controller.warningState.parsedConfig?.compressor?.isSwap).toBe(true);
    expect(controller.warningState.parsedConfig?.chainOrder?.[0]).toBe(
      "reverb",
    );
  });

  it("loads the current valid preset only when the device is connected", async () => {
    const controller = new JsonLoaderController();
    controller.presets.presetNameInput = "My patch";
    mocks.store.isConnected = false;
    controller.jsonText = "{";

    await controller.loadToDevice();
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();

    mocks.store.isConnected = true;
    controller.jsonText = JSON.stringify(DEFAULT_MG30_CONFIG);
    await controller.loadToDevice();

    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(
      DEFAULT_MG30_CONFIG,
      "My patch",
      { completionDelayMs: 1500 },
    );
  });
});
