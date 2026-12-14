import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { JsonLoaderController } from "$lib/mg30/jsonLoaderController.svelte";
import { presetLibrary } from "$lib/mg30/presetLibraryStore.svelte";
import { presetRepository } from "$lib/mg30/presetRepository.svelte";
import { CC_MAPPING_DICT, MODEL_BASE_DICT } from "$lib/mg30/constants";
import { getBlockModelName } from "$lib/mg30/blockHelpers";
import { getModelSourceBlock } from "$lib/mg30/swap";
import { resolveModelSelection } from "$lib/mg30/midiMapping";
import type { EffectBlock } from "$lib/mg30/types/mg30";
import type { EditorDraft } from "$lib/mg30/draftStorage";

const mocks = vi.hoisted(() => ({
  store: {
    activeConfig: null as object | null,
    activePresetName: "Current",
    activeConfigUpdatedAt: 0,
    activeAdditionalInfo: "",
    setActiveAdditionalInfo: vi.fn(),
    appState: "ready",
    isConnected: true,
    liveCCEnabled: true,
    isResettingBypass: false,
    notify: vi.fn(),
    setActivePreset: vi.fn(),
    setBlockModel: vi.fn(),
    setBlockParam: vi.fn(),
    loadPresetToDevice: vi.fn(),
    syncConfigToDevice: vi.fn(),
    focusBlockOnDevice: vi.fn(),
    setPedalPresetName: vi.fn(),
  },
  deviceHandler: null as ((bytes: number[]) => void) | null,
  loadGeneratedJsonOutput: vi.fn(() => ""),
  saveAdditionalInfo: vi.fn(),
  saveGeneratedJsonOutput: vi.fn(),
  loadEditorDraft: vi.fn<() => EditorDraft | null>(() => null),
  saveEditorDraft: vi.fn(() => true),
}));

vi.mock("$lib/mg30/mg30State.svelte", () => ({ mg30Store: mocks.store }));
vi.mock("$lib/mg30/devicePresets", () => ({
  identifyPedalPreset: vi.fn(),
  readEditBufferSnapshot: vi.fn(async () => ({ slots: [], name: "", program: 0 })),
  savePatchToCurrentPreset: vi.fn(),
}));
vi.mock("$lib/mg30/midiInput", () => ({
  startDeviceListener: vi.fn(async (handler: (bytes: number[]) => void) => {
    mocks.deviceHandler = handler;
    return () => {
      mocks.deviceHandler = null;
    };
  }),
}));
vi.mock("$lib/ai/storage", () => ({
  loadGeneratedJsonOutput: mocks.loadGeneratedJsonOutput,
  loadAdditionalInfo: () => "",
  saveAdditionalInfo: mocks.saveAdditionalInfo,
  saveGeneratedJsonOutput: mocks.saveGeneratedJsonOutput,
}));
vi.mock("$lib/mg30/draftStorage", () => ({
  loadEditorDraft: mocks.loadEditorDraft,
  saveEditorDraft: mocks.saveEditorDraft,
}));

describe("JSON loader controller", () => {
  beforeEach(() => {
    mocks.store.activeConfig = null;
    mocks.store.activePresetName = "Current";
    mocks.store.activeConfigUpdatedAt = 0;
    mocks.store.appState = "ready";
    mocks.store.isConnected = true;
    mocks.store.liveCCEnabled = true;
    mocks.store.notify.mockClear();
    mocks.store.setActivePreset.mockClear();
    mocks.store.setBlockModel.mockClear();
    mocks.store.setBlockParam.mockClear();
    mocks.store.loadPresetToDevice.mockClear();
    mocks.store.loadPresetToDevice.mockResolvedValue(true);
    mocks.store.syncConfigToDevice.mockClear();
    mocks.store.syncConfigToDevice.mockResolvedValue(true);
    mocks.loadGeneratedJsonOutput.mockReturnValue("");
    mocks.saveAdditionalInfo.mockClear();
    mocks.saveGeneratedJsonOutput.mockClear();
    mocks.loadEditorDraft.mockReset();
    mocks.loadEditorDraft.mockReturnValue(null);
    mocks.saveEditorDraft.mockClear();
    mocks.saveEditorDraft.mockReturnValue(true);
    presetLibrary.reset();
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
    presetLibrary.selectedPresetId = "old-selection";
    const event = {
      clipboardData: {
        getData: () => JSON.stringify(DEFAULT_MG30_CONFIG),
      },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;

    controller.handlePaste(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(presetLibrary.selectedPresetId).toBe("");
    expect(controller.jsonText).toBe(JSON.stringify(DEFAULT_MG30_CONFIG, null, 4));
    expect(controller.isModifiedFromBaseline).toBe(false);
  });

  it("supports editor shortcuts for undo, redo, formatting, and baseline reset", async () => {
    const controller = new JsonLoaderController();
    presetLibrary.presetNameInput = "Current";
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

    await controller.resetToPresetBaseline();
    expect(JSON.parse(controller.jsonText)).toEqual(DEFAULT_MG30_CONFIG);
    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(DEFAULT_MG30_CONFIG, "Current", {
      completionDelayMs: 0,
    });
    expect(mocks.store.notify).toHaveBeenCalledWith("success", expect.stringContaining("Reloaded"));
  });

  it("updates JSON and sends the matching live parameter change", () => {
    const controller = new JsonLoaderController();

    controller.blocks.changeBlockParam("amp", "bass", 67);

    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(67);
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith("amp", "starlift", "bass", 67, "amp");
    expect(controller.canUndo).toBe(true);
  });

  it("coalesces slider input into one undo step while updating JSON immediately", () => {
    mocks.store.liveCCEnabled = false;
    const controller = new JsonLoaderController();
    const originalValue = controller.warningState.parsedConfig?.amp?.parameter?.bass;

    controller.blocks.changeBlockParam("amp", "bass", 55, false);
    controller.blocks.changeBlockParam("amp", "bass", 60, false);
    controller.blocks.changeBlockParam("amp", "bass", 65, false);

    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(65);
    expect(controller.canUndo).toBe(false);
    expect(mocks.store.setBlockParam).toHaveBeenLastCalledWith(
      "amp",
      "starlift",
      "bass",
      65,
      "amp",
    );

    controller.blocks.commitSliderHistory();
    expect(controller.canUndo).toBe(true);
    controller.undo();
    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(originalValue);
    expect(mocks.store.liveCCEnabled).toBe(false);
    expect(mocks.store.syncConfigToDevice).not.toHaveBeenCalled();
  });

  it("syncs live editor state to the device on undo and redo", async () => {
    const controller = new JsonLoaderController();

    controller.blocks.changeBlockParam("amp", "bass", 60, false);
    controller.blocks.commitSliderHistory();
    mocks.store.setBlockParam.mockClear();

    await controller.undo();
    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(
      DEFAULT_MG30_CONFIG.amp?.parameter?.bass,
    );
    expect(mocks.store.setBlockParam).toHaveBeenLastCalledWith(
      "amp",
      "starlift",
      "bass",
      DEFAULT_MG30_CONFIG.amp?.parameter?.bass,
      "amp",
    );
    expect(mocks.store.syncConfigToDevice).not.toHaveBeenCalled();
    expect(mocks.store.liveCCEnabled).toBe(true);

    await controller.redo();
    expect(controller.warningState.parsedConfig?.amp?.parameter?.bass).toBe(60);
    expect(mocks.store.setBlockParam).toHaveBeenLastCalledWith(
      "amp",
      "starlift",
      "bass",
      60,
      "amp",
    );
    expect(mocks.store.syncConfigToDevice).not.toHaveBeenCalled();
    expect(mocks.store.liveCCEnabled).toBe(true);
  });

  it("uses a full device sync for undoing a model change", async () => {
    const controller = new JsonLoaderController();
    controller.blocks.changeBlockModel("amp", "jazzClean");

    await controller.undo();

    expect(mocks.store.syncConfigToDevice).toHaveBeenCalledWith(DEFAULT_MG30_CONFIG);
    expect(mocks.store.liveCCEnabled).toBe(true);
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

    expect(presetLibrary.presetNameInput).toBe("Pasted preset");
    expect(mocks.saveAdditionalInfo).toHaveBeenCalledWith("Notes\n\nAI notes");
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "success",
      expect.stringContaining("tone reasoning"),
    );
    expect(controller.warningState.parsedConfig).not.toHaveProperty("additionalInfo");
  });

  it("applies model, swap, chain, and IR mic edits to JSON and live controls", () => {
    const controller = new JsonLoaderController();
    controller.blocks.changeBlockModel("compressor", "kComp");

    expect(controller.warningState.parsedConfig?.compressor).toMatchObject({
      name: "kComp",
      parameter: { sustain: 50, level: 50, clipping: 50 },
    });
    expect(mocks.store.setBlockModel).toHaveBeenCalledWith("compressor", "kComp", "compressor");

    controller.jsonText = JSON.stringify({
      ...DEFAULT_MG30_CONFIG,
      ir: {
        cabinetName: "jz120",
        micConfig: { irMicType: "u87", irMicPosition: "edge" },
        cabinetParameter: { levelIr: 0 },
      },
    });
    controller.blocks.changeBlockModel("ir", "dr112");
    expect(mocks.store.setBlockModel).toHaveBeenCalledWith("ir", "dr112", "ir");
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith("ir", "dr112", "irMicType", "u87", "ir");
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "irMicPosition",
      "edge",
      "ir",
    );

    controller.blocks.changeIrMic("irMicPosition", "middle");
    expect(controller.warningState.parsedConfig?.ir?.micConfig?.irMicPosition).toBe("middle");
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith(
      "ir",
      "dr112",
      "irMicPosition",
      "middle",
      "ir",
    );
    controller.blocks.changeBlockParam("ir", "lowCut", 120);
    expect(controller.warningState.parsedConfig?.ir?.cabinetParameter?.lowCut).toBe(120);
    expect(mocks.store.setBlockParam).toHaveBeenCalledWith("ir", "dr112", "lowCut", 120, "ir");

    controller.blocks.toggleSwap("compressor", true);
    controller.blocks.reorderChain("reverb", "noiseGate");
    expect(controller.warningState.parsedConfig?.compressor?.isSwap).toBe(true);
    expect(controller.warningState.parsedConfig?.chainOrder?.[0]).toBe("reverb");
  });

  it("loads the current valid preset only when the device is connected", async () => {
    const controller = new JsonLoaderController();
    presetLibrary.presetNameInput = "My patch";
    mocks.store.isConnected = false;
    controller.jsonText = "{";

    await controller.loadToDevice();
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();

    mocks.store.isConnected = true;
    controller.jsonText = JSON.stringify(DEFAULT_MG30_CONFIG);
    await controller.loadToDevice();

    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(DEFAULT_MG30_CONFIG, "My patch", {
      completionDelayMs: 200,
    });
  });

  it("previews a selected preset without enabling live CC and can explicitly load it", async () => {
    const controller = new JsonLoaderController();
    presetRepository.presets = [
      {
        id: "saved-1",
        name: "Saved preset",
        config: DEFAULT_MG30_CONFIG,
        updatedAt: 1,
      },
    ];
    presetLibrary.selectedPresetId = "saved-1";

    controller.previewSelectedPreset();

    expect(mocks.store.liveCCEnabled).toBe(false);
    expect(mocks.store.loadPresetToDevice).not.toHaveBeenCalled();
    expect(controller.warningState.parsedConfig).toEqual(DEFAULT_MG30_CONFIG);

    await controller.loadSelectedPreset();

    expect(mocks.store.loadPresetToDevice).toHaveBeenCalledWith(
      DEFAULT_MG30_CONFIG,
      "Saved preset",
      { completionDelayMs: 200 },
    );
  });

  it("restores a newer draft with its own baseline and preset name", async () => {
    const draftJson = JSON.stringify(
      {
        ...DEFAULT_MG30_CONFIG,
        amp: { name: "brit800", parameter: { gain: 40 } },
        presetName: "Draft",
      },
      null,
      4,
    );
    mocks.loadEditorDraft.mockReturnValue({
      json: draftJson,
      baseline: JSON.stringify(DEFAULT_MG30_CONFIG, null, 4),
      presetId: "",
      presetName: "Draft tone",
      savedAt: 5000,
    });

    const controller = new JsonLoaderController();

    // `presetName` belongs to the preset, not the patch definition, so it is
    // stripped on load, while the draft itself still wins.
    expect(controller.jsonText).toContain("brit800");
    expect(controller.jsonText).not.toContain("presetName");
    expect(presetLibrary.presetNameInput).toBe("Draft tone");
    expect(controller.isModifiedFromBaseline).toBe(true);

    controller.resetToPresetBaseline();
    await Promise.resolve();
    expect(controller.jsonText).toBe(JSON.stringify(DEFAULT_MG30_CONFIG, null, 4));
  });

  it("ignores a draft older than a patch pushed in from outside the editor", () => {
    mocks.store.activeConfig = DEFAULT_MG30_CONFIG;
    mocks.store.activeConfigUpdatedAt = 9000;
    mocks.loadEditorDraft.mockReturnValue({
      json: '{"amp":{}}',
      baseline: '{"amp":{}}',
      presetId: "",
      presetName: "Stale draft",
      savedAt: 5000,
    });

    const controller = new JsonLoaderController();

    expect(controller.jsonText).toBe(JSON.stringify(DEFAULT_MG30_CONFIG, null, 4));
    expect(controller.isModifiedFromBaseline).toBe(false);
  });

  it("coalesces draft writes and flushes the pending one on demand", () => {
    vi.useFakeTimers();
    try {
      const controller = new JsonLoaderController();

      // Untouched editor: nothing to write.
      controller.persistDraft();
      vi.advanceTimersByTime(500);
      expect(mocks.saveEditorDraft).not.toHaveBeenCalled();

      // Several edits inside the window produce a single write.
      controller.jsonText = '{"amp":{}}';
      controller.persistDraft();
      controller.jsonText = '{"amp":{"name":"x"}}';
      controller.persistDraft();
      expect(mocks.saveEditorDraft).not.toHaveBeenCalled();

      vi.advanceTimersByTime(250);
      expect(mocks.saveEditorDraft).toHaveBeenCalledTimes(1);
      expect(mocks.saveEditorDraft).toHaveBeenCalledWith(
        expect.objectContaining({ json: '{"amp":{"name":"x"}}' }),
      );

      // Repeating the same state is a no-op.
      controller.persistDraft();
      vi.advanceTimersByTime(500);
      expect(mocks.saveEditorDraft).toHaveBeenCalledTimes(1);

      // A rename followed by an explicit flush does not wait for the timer.
      presetLibrary.presetNameInput = "Renamed";
      controller.persistDraft();
      controller.flushDraft();
      expect(mocks.saveEditorDraft).toHaveBeenCalledTimes(2);
      expect(mocks.saveEditorDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({ presetName: "Renamed" }),
      );

      // Nothing pending: flushing again is harmless.
      controller.flushDraft();
      expect(mocks.saveEditorDraft).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("mirrors the opened block on the pedal and stays quiet when closing", () => {
    const controller = new JsonLoaderController();

    controller.selectBlock("noiseGate");

    expect(controller.selectedBlock).toBe("noiseGate");
    expect(mocks.store.focusBlockOnDevice).toHaveBeenCalledWith("noiseGate");

    mocks.store.focusBlockOnDevice.mockClear();
    controller.selectBlock(null);

    expect(controller.selectedBlock).toBeNull();
    expect(mocks.store.focusBlockOnDevice).not.toHaveBeenCalled();
  });

  it("follows a knob turned on the pedal while live CC is on", async () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: "starlift", parameter: { bass: 40 } } },
      null,
      4,
    );
    await controller.mount();

    // Writing the editor text turns live CC off; a device load turns it back on.
    mocks.store.liveCCEnabled = true;

    expect(mocks.deviceHandler).toBeTypeOf("function");
    const bassCc = (CC_MAPPING_DICT.knob.amp as Record<number, number>)[1];
    mocks.deviceHandler!([0xb0, bassCc, 77]);

    console.log("DEBUG amp:", JSON.stringify(JSON.parse(controller.jsonText).amp));
    expect(JSON.parse(controller.jsonText).amp.parameter.bass).toBe(77);
  });

  it("pauses live CC when the pedal reports a different model", async () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: "starlift" } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    // Model 1 is not the amp in the editor: the pedal moved to another patch.
    mocks.deviceHandler!([0xb0, CC_MAPPING_DICT.select.amp, 1]);

    expect(mocks.store.liveCCEnabled).toBe(false);
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "warning",
      expect.stringContaining("no longer matches"),
    );
    // The editor keeps the patch the user was working on.
    expect(JSON.parse(controller.jsonText).amp.name).toBe("starlift");
  });

  it("keeps live CC on when the pedal only toggles a known model", async () => {
    const controller = new JsonLoaderController();
    const ampModel = Object.keys(MODEL_BASE_DICT.amp)[0];
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: ampModel } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    mocks.deviceHandler!([0xb0, CC_MAPPING_DICT.select.amp, 1 | 0x40]);

    expect(mocks.store.liveCCEnabled).toBe(true);
    expect(JSON.parse(controller.jsonText).amp.bypass).toBe(true);
  });

  it("ignores pedal traffic when live CC is off or a load is running", async () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: "starlift", parameter: { bass: 40 } } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;
    const bassCc = (CC_MAPPING_DICT.knob.amp as Record<number, number>)[1];

    mocks.store.liveCCEnabled = false;
    mocks.deviceHandler!([0xb0, bassCc, 77]);
    expect(JSON.parse(controller.jsonText).amp.parameter.bass).toBe(40);

    mocks.store.liveCCEnabled = true;
    mocks.store.appState = "loading";
    mocks.deviceHandler!([0xb0, bassCc, 77]);
    expect(JSON.parse(controller.jsonText).amp.parameter.bass).toBe(40);

    mocks.store.appState = "ready";
    mocks.deviceHandler!([0xb0, bassCc, 77]);
    expect(JSON.parse(controller.jsonText).amp.parameter.bass).toBe(77);
  });
  it("applies a bypass made on the pedal", async () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, efx: { name: "rcBoost", parameter: {} } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    const efxModel = Object.keys(MODEL_BASE_DICT.efx)[0];
    const efxIndex = Object.keys(MODEL_BASE_DICT.efx).indexOf("rcBoost") + 1;
    mocks.deviceHandler!([0xb0, CC_MAPPING_DICT.select.efx, efxIndex | 0x40]);

    const efx = JSON.parse(controller.jsonText).efx;
    expect(efx.bypass).toBe(true);
    expect(efx.name).toBe("rcBoost");
    expect(efxModel).toBeTypeOf("string");
  });

  it("follows the screen the pedal was paged to", async () => {
    const controller = new JsonLoaderController();
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    mocks.deviceHandler!([0xb0, 78, CC_MAPPING_DICT.select.noiseGate]);

    expect(controller.selectedBlock).toBe("noiseGate");
    // A focus from the pedal must not be echoed straight back to it.
    expect(mocks.store.focusBlockOnDevice).not.toHaveBeenCalled();
  });
  it("sends the bypass bit when a block is switched off", () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: "starlift", parameter: {} } },
      null,
      4,
    );

    controller.blocks.toggleBypass("amp", true);

    expect(JSON.parse(controller.jsonText).amp.bypass).toBe(true);
    expect(mocks.store.setBlockModel).toHaveBeenCalledWith("amp", "starlift", "amp", true);
  });
  it("turns live CC off when the pedal no longer holds the edited patch", async () => {
    const { readEditBufferSnapshot } = await import("$lib/mg30/devicePresets");
    const controller = new JsonLoaderController();
    const ampModel = Object.keys(MODEL_BASE_DICT.amp)[0];
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: ampModel } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    // The pedal reports a different amp model than the one in the editor.
    const slots = new Array<number>(11).fill(0);
    slots[CC_MAPPING_DICT.select.amp] = 9;
    vi.mocked(readEditBufferSnapshot).mockResolvedValue({ slots, name: "", program: 7 });

    await controller.checkPedalSync();

    expect(mocks.store.liveCCEnabled).toBe(false);
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "warning",
      expect.stringContaining("no longer matches"),
    );
  });

  it("keeps live CC on while the pedal still matches the editor", async () => {
    const { readEditBufferSnapshot } = await import("$lib/mg30/devicePresets");
    const controller = new JsonLoaderController();
    const ampModel = Object.keys(MODEL_BASE_DICT.amp)[0];
    controller.jsonText = JSON.stringify(
      { ...DEFAULT_MG30_CONFIG, amp: { name: ampModel } },
      null,
      4,
    );
    await controller.mount();
    mocks.store.liveCCEnabled = true;

    // Mirror the whole config the way the pedal would report it.
    const slots = new Array<number>(11).fill(0);
    const config = JSON.parse(controller.jsonText);
    for (const [block, slot] of Object.entries(CC_MAPPING_DICT.select) as Array<
      [EffectBlock, number]
    >) {
      const model = getBlockModelName(block, config[block]);
      if (!model) continue;
      const expected = resolveModelSelection(
        block,
        model,
        getModelSourceBlock(block, config[block]),
        config[block]?.bypass === true,
      );
      if (expected) slots[slot] = expected.value;
    }
    vi.mocked(readEditBufferSnapshot).mockResolvedValue({ slots, name: "", program: 7 });

    await controller.checkPedalSync();

    expect(mocks.store.liveCCEnabled).toBe(true);
  });
  it("stops checking the pedal once the page is left", async () => {
    const { readEditBufferSnapshot } = await import("$lib/mg30/devicePresets");
    const controller = new JsonLoaderController();
    await controller.mount();
    mocks.store.liveCCEnabled = true;
    vi.mocked(readEditBufferSnapshot).mockClear();

    controller.dispose();
    await controller.checkPedalSync();

    expect(readEditBufferSnapshot).not.toHaveBeenCalled();
  });
  it("publishes the preset name the pedal reports", async () => {
    const { readEditBufferSnapshot } = await import("$lib/mg30/devicePresets");
    const controller = new JsonLoaderController();
    await controller.mount();
    vi.mocked(readEditBufferSnapshot).mockResolvedValue({
      slots: new Array(11).fill(0),
      name: "MK Slap Root",
      program: 114,
    });

    await controller.checkPedalSync();

    expect(mocks.store.setPedalPresetName).toHaveBeenCalledWith("MK Slap Root");
  });
  it("reports tone-safety issues and applies the fixes as one step", () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(
      {
        ...DEFAULT_MG30_CONFIG,
        amp: { name: "brit800", parameter: { gain: 80, master: 90, level: 96 } },
        ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 10 } },
      },
      null,
      4,
    );

    expect(controller.safetyIssues.length).toBeGreaterThan(0);
    expect(controller.canApplySafetyFixes).toBe(true);
    expect(controller.safetySummary).toContain("Output stage overload");

    controller.applySafetyFixes();

    const fixed = JSON.parse(controller.jsonText);
    expect(fixed.amp.parameter.level).toBeLessThan(96);
    expect(controller.canUndo).toBe(true);
    expect(mocks.store.notify).toHaveBeenCalledWith(
      "success",
      expect.stringContaining("tone-safety fix"),
    );
  });

  it("reports a clean patch as safe", () => {
    const controller = new JsonLoaderController();
    controller.jsonText = JSON.stringify(DEFAULT_MG30_CONFIG, null, 4);

    expect(controller.canApplySafetyFixes).toBe(false);
    expect(controller.safetySummary).toBeNull();
  });
});
