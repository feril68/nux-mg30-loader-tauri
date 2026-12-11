import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";
import {
  DEFAULT_MG30_CONFIG,
  DEFAULT_PRESET_NAME,
} from "$lib/mg30/constants/defaults";
import { getBlockModelName, irCabinetHasMic } from "$lib/mg30/blockHelpers";
import {
  applyBlockModelChangeToConfig,
  applyBlockParamChangeToConfig,
  applyChainReorderToConfig,
  applyIrMicChangeToConfig,
  applySwapToggleToConfig,
  DEFAULT_MG30_CHAIN,
} from "$lib/mg30/configMutations";
import { getModelSourceBlock } from "$lib/mg30/swap";
import {
  extractJsonAndNotesFromPaste,
  formatPastedJsonIf,
} from "$lib/json/paste";
import {
  formatValidationIssuesForDisplay,
  getMG30ValidationIssues,
  isMG30FullConfigLike,
  parseCleanMG30Config,
} from "$lib/mg30/mg30JsonValidation";
import {
  type SavedPreset,
  loadSavedPresets,
  savePresetToLibrary,
  deletePresetFromLibrary,
  exportPresetAsJsonFile,
  parseImportedPresetFile,
} from "$lib/mg30/presetLibrary";
import {
  loadGeneratedJsonOutput,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { mg30Store } from "$lib/mg30/mg30State.svelte";

const MAX_HISTORY = 50;

export class JsonLoaderController {
  jsonText = $state("");
  baselineJson = $state("");
  undoStack = $state<string[]>([]);
  redoStack = $state<string[]>([]);
  lastCommittedJson = "";

  savedPresets = $state<SavedPreset[]>([]);
  selectedPresetId = $state("");
  presetNameInput = $state(mg30Store.activePresetName || DEFAULT_PRESET_NAME);
  selectedBlock = $state<EffectBlock | null>(null);

  warningState = $derived.by(() => {
    const source = this.jsonText.trim();
    if (!source) {
      return {
        message:
          "JSON is empty. Paste or type a valid MG-30 config to enable loading.",
        level: "error" as const,
        parsedConfig: null as MG30FullConfig | null,
      };
    }
    try {
      const parsed = JSON.parse(source) as unknown;
      const issues = getMG30ValidationIssues(parsed);
      if (issues.length > 0) {
        return {
          message: `JSON is valid, but MG-30 config has issues: ${formatValidationIssuesForDisplay(issues)}.`,
          level: "warning" as const,
          parsedConfig: null as MG30FullConfig | null,
        };
      }
      return {
        message: null,
        level: null,
        parsedConfig: parsed as MG30FullConfig,
      };
    } catch {
      return {
        message:
          "Invalid JSON format. Continue editing until this warning disappears.",
        level: "error" as const,
        parsedConfig: null as MG30FullConfig | null,
      };
    }
  });

  chainBlocks = $derived<EffectBlock[]>(
    this.warningState.parsedConfig?.chainOrder?.length
      ? this.warningState.parsedConfig.chainOrder
      : DEFAULT_MG30_CHAIN,
  );

  isModifiedFromBaseline = $derived(this.jsonText !== this.baselineJson);
  canUndo = $derived(this.undoStack.length > 0);
  canRedo = $derived(this.redoStack.length > 0);
  canReset = $derived(
    this.isModifiedFromBaseline || this.canUndo || this.canRedo,
  );
  canLoadToDevice = $derived(
    mg30Store.isConnected && !this.warningState.message,
  );

  constructor() {
    const initial = this.resolveInitialJsonText();
    this.jsonText = initial;
    this.baselineJson = initial;
    this.lastCommittedJson = initial;
  }

  mount() {
    this.savedPresets = loadSavedPresets();
  }

  syncActivePreset() {
    if (this.warningState.parsedConfig) {
      mg30Store.setActivePreset(
        this.warningState.parsedConfig,
        this.presetNameInput,
      );
    }
  }

  private resolveInitialJsonText(): string {
    if (mg30Store.activeConfig) {
      return JSON.stringify(mg30Store.activeConfig, null, 4);
    }
    const cleaned = parseCleanMG30Config(loadGeneratedJsonOutput());
    if (cleaned) {
      return JSON.stringify(cleaned, null, 4);
    }
    return JSON.stringify(DEFAULT_MG30_CONFIG, null, 4);
  }

  // --- Undo / Redo / Baseline ---

  private pushUndoSnapshot(snapshot: string) {
    this.undoStack = [...this.undoStack.slice(-(MAX_HISTORY - 1)), snapshot];
    this.redoStack = [];
  }

  setJsonWithHistory(nextJson: string) {
    if (nextJson === this.jsonText) return;
    this.pushUndoSnapshot(this.jsonText);
    this.jsonText = nextJson;
    this.lastCommittedJson = nextJson;
  }

  setNewPresetBaseline(nextJson: string) {
    this.baselineJson = nextJson;
    this.undoStack = [];
    this.redoStack = [];
    this.jsonText = nextJson;
    this.lastCommittedJson = nextJson;
  }

  commitManualTextareaSnapshot() {
    if (this.jsonText !== this.lastCommittedJson) {
      this.pushUndoSnapshot(this.lastCommittedJson);
      this.lastCommittedJson = this.jsonText;
    }
  }

  undo() {
    if (this.undoStack.length === 0) return;
    const previous = this.undoStack[this.undoStack.length - 1];
    this.undoStack = this.undoStack.slice(0, -1);
    this.redoStack = [...this.redoStack, this.jsonText];
    this.jsonText = previous;
    this.lastCommittedJson = previous;
  }

  redo() {
    if (this.redoStack.length === 0) return;
    const next = this.redoStack[this.redoStack.length - 1];
    this.redoStack = this.redoStack.slice(0, -1);
    this.undoStack = [...this.undoStack, this.jsonText];
    this.jsonText = next;
    this.lastCommittedJson = next;
  }

  resetToPresetBaseline() {
    this.jsonText = this.baselineJson;
    this.lastCommittedJson = this.baselineJson;
    this.undoStack = [];
    this.redoStack = [];
    const label = this.presetNameInput.trim() || "current preset";
    mg30Store.status = `↺ Reset "${label}" to its saved state`;
  }

  tryFormatEditorJson() {
    const formatted = formatPastedJsonIf(this.jsonText, isMG30FullConfigLike);
    if (formatted) {
      this.setJsonWithHistory(formatted);
    } else {
      this.commitManualTextareaSnapshot();
    }
  }

  handleEditorKeydown(event: KeyboardEvent) {
    const isMod = event.ctrlKey || event.metaKey;
    if (isMod && event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      this.tryFormatEditorJson();
    } else if (isMod && !event.shiftKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      this.undo();
    } else if (
      (isMod && event.key.toLowerCase() === "y") ||
      (isMod && event.shiftKey && event.key.toLowerCase() === "z")
    ) {
      event.preventDefault();
      this.redo();
    }
  }

  // --- Paste Handling ---

  handlePaste(event: ClipboardEvent) {
    const pastedText = event.clipboardData?.getData("text") ?? "";
    if (!pastedText) return;

    const extracted = extractJsonAndNotesFromPaste(
      pastedText,
      isMG30FullConfigLike,
    );
    if (extracted) {
      event.preventDefault();
      if (extracted.presetName) {
        this.presetNameInput = extracted.presetName;
      }
      if (extracted.formattedJson) {
        this.selectedPresetId = "";
        this.setNewPresetBaseline(extracted.formattedJson);
        saveGeneratedJsonOutput(extracted.formattedJson);
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes);
        }
        mg30Store.status = extracted.notes
          ? "✅ Extracted JSON & saved tone reasoning to AI Info"
          : "✅ Extracted and formatted JSON from chat reply";
      } else {
        this.setJsonWithHistory(extracted.rawJson);
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes);
        }
        mg30Store.status = "⚠ Extracted JSON block, check syntax warnings";
      }
      return;
    }

    const formatted = formatPastedJsonIf(pastedText, isMG30FullConfigLike);
    if (formatted) {
      this.selectedPresetId = "";
      this.setNewPresetBaseline(formatted);
      event.preventDefault();
      return;
    }

    setTimeout(() => this.tryFormatEditorJson(), 0);
  }

  // --- Block & Device Actions ---

  private commitConfigUpdate(nextConfig: MG30FullConfig | null) {
    if (!nextConfig) return;
    this.setJsonWithHistory(JSON.stringify(nextConfig, null, 4));
  }

  reorderChain(sourceBlock: EffectBlock, targetBlock: EffectBlock) {
    if (!this.warningState.parsedConfig) return;
    this.commitConfigUpdate(
      applyChainReorderToConfig(
        this.warningState.parsedConfig,
        sourceBlock,
        targetBlock,
      ),
    );
  }

  toggleSwap(block: EffectBlock, nextSwap: boolean) {
    if (!this.warningState.parsedConfig) return;
    this.commitConfigUpdate(
      applySwapToggleToConfig(this.warningState.parsedConfig, block, nextSwap),
    );
  }

  changeBlockModel(block: EffectBlock, newModel: string) {
    if (!this.warningState.parsedConfig) return;
    const currentBlockCfg = this.warningState.parsedConfig[block];
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg);
    const nextConfig = applyBlockModelChangeToConfig(
      this.warningState.parsedConfig,
      block,
      newModel,
      sourceBlock,
    );
    this.commitConfigUpdate(nextConfig);

    if (block === "ir") {
      const hasMic = irCabinetHasMic(newModel);
      const nextMicType = currentBlockCfg?.micConfig?.irMicType || "s57";
      const nextMicPos = currentBlockCfg?.micConfig?.irMicPosition || "center";
      if (newModel) {
        mg30Store.setBlockModel("ir", newModel, "ir");
        if (hasMic) {
          mg30Store.setBlockParam(
            "ir",
            newModel,
            "irMicType",
            nextMicType,
            "ir",
          );
          mg30Store.setBlockParam(
            "ir",
            newModel,
            "irMicPosition",
            nextMicPos,
            "ir",
          );
        }
      }
      return;
    }

    if (newModel) {
      mg30Store.setBlockModel(block, newModel, sourceBlock);
    }
  }

  changeIrMic(field: "irMicType" | "irMicPosition", value: string) {
    if (!this.warningState.parsedConfig) return;
    const cabModel = getBlockModelName("ir", this.warningState.parsedConfig.ir);
    const nextConfig = applyIrMicChangeToConfig(
      this.warningState.parsedConfig,
      field,
      value,
    );
    if (!nextConfig || !cabModel) return;
    this.commitConfigUpdate(nextConfig);
    mg30Store.setBlockParam("ir", cabModel, field, value, "ir");
  }

  changeBlockParam(block: EffectBlock, paramKey: string, rawValue: number) {
    if (!this.warningState.parsedConfig) return;
    const currentBlockCfg = this.warningState.parsedConfig[block];
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg);
    const nextConfig = applyBlockParamChangeToConfig(
      this.warningState.parsedConfig,
      block,
      paramKey,
      rawValue,
    );
    if (!nextConfig) return;
    this.commitConfigUpdate(nextConfig);

    if (block === "ir") {
      const cabModel = getBlockModelName("ir", currentBlockCfg);
      if (cabModel) {
        mg30Store.setBlockParam("ir", cabModel, paramKey, rawValue, "ir");
      }
      return;
    }

    const modelName = getBlockModelName(block, currentBlockCfg);
    if (modelName) {
      mg30Store.setBlockParam(
        block,
        modelName,
        paramKey,
        rawValue,
        sourceBlock,
      );
    }
  }

  async loadToDevice() {
    if (!this.canLoadToDevice || !this.warningState.parsedConfig) return;
    await mg30Store.loadPresetToDevice(
      this.warningState.parsedConfig,
      this.presetNameInput,
      {
        completionDelayMs: 1500,
      },
    );
  }

  // --- Preset Library Actions ---

  async selectPreset(presetId: string) {
    let config: MG30FullConfig;
    let name: string;
    if (!presetId) {
      config = DEFAULT_MG30_CONFIG;
      name = DEFAULT_PRESET_NAME;
    } else {
      const found = this.savedPresets.find((p) => p.id === presetId);
      if (!found) return;
      config = found.config;
      name = found.name;
    }
    this.presetNameInput = name;
    this.setNewPresetBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(config, name);
    if (mg30Store.isConnected) {
      await mg30Store.loadPresetToDevice(config, name, {
        completionDelayMs: 1500,
      });
    } else {
      mg30Store.status = `Loaded "${name}" into editor. Connect MG-30 to load to device.`;
    }
  }

  saveCurrentPreset() {
    if (this.warningState.message || !this.warningState.parsedConfig) {
      mg30Store.status = "⛔ Fix JSON errors before saving preset";
      return;
    }
    const trimmedName = this.presetNameInput.trim() || DEFAULT_PRESET_NAME;
    this.presetNameInput = trimmedName;
    this.savedPresets = savePresetToLibrary(
      trimmedName,
      this.warningState.parsedConfig,
    );
    const saved = this.savedPresets.find(
      (p) => p.name.toLowerCase() === trimmedName.toLowerCase(),
    );
    if (saved) this.selectedPresetId = saved.id;
    this.setNewPresetBaseline(
      JSON.stringify(this.warningState.parsedConfig, null, 4),
    );
    mg30Store.setActivePreset(this.warningState.parsedConfig, trimmedName);
    mg30Store.status = `✅ Saved "${trimmedName}"`;
  }

  deleteSelectedPreset() {
    if (!this.selectedPresetId) return;
    this.savedPresets = deletePresetFromLibrary(this.selectedPresetId);
    this.selectedPresetId = "";
    mg30Store.status = "🗑 Deleted preset from library";
  }

  async exportJson() {
    if (this.warningState.message || !this.warningState.parsedConfig) return;
    try {
      const savedPath = await exportPresetAsJsonFile(
        this.presetNameInput,
        this.warningState.parsedConfig,
      );
      mg30Store.status = `✅ Exported to ${savedPath}`;
    } catch (err) {
      mg30Store.status = `❌ Export failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async importFile(file: File) {
    try {
      const { name, config } = await parseImportedPresetFile(file);
      this.presetNameInput = name;
      this.savedPresets = savePresetToLibrary(name, config);
      const imported = this.savedPresets.find(
        (p) => p.name.toLowerCase() === name.trim().toLowerCase(),
      );
      if (imported) this.selectedPresetId = imported.id;
      this.setNewPresetBaseline(JSON.stringify(config, null, 4));
      mg30Store.setActivePreset(config, name);
      mg30Store.status = `✅ Imported "${name}"`;
    } catch (err) {
      mg30Store.status = `❌ ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
