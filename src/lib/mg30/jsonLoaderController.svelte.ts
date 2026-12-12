import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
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
  formatPastedJsonIf,
} from "$lib/json/paste";
import { resolveJsonEditorPaste } from "$lib/json/editorPaste";
import {
  formatValidationIssuesForDisplay,
  getMG30ValidationIssues,
  isMG30FullConfigLike,
  parseCleanMG30Config,
} from "$lib/mg30/mg30JsonValidation";
import {
  loadGeneratedJsonOutput,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import { createJsonHistory } from "$lib/mg30/jsonHistory.svelte";
import { JsonPresetController } from "$lib/mg30/jsonPresetController.svelte";
import { loadEditorDraft, saveEditorDraft } from "$lib/mg30/draftStorage";

interface HistoryParamChange {
  block: EffectBlock;
  param: string;
  value: number;
}

const HISTORY_SYNC_BLOCKS: EffectBlock[] = ["wah", ...DEFAULT_MG30_CHAIN];

function findSingleHistoryParamChange(
  previous: MG30FullConfig,
  next: MG30FullConfig,
): HistoryParamChange | null {
  const withoutParameters = (config: MG30FullConfig) => {
    const copy = { ...config };
    for (const block of HISTORY_SYNC_BLOCKS) {
      const blockConfig = copy[block];
      if (!blockConfig) continue;
      const normalizedBlock = { ...blockConfig };
      if (block === "ir") {
        delete normalizedBlock.cabinetParameter;
      } else {
        delete normalizedBlock.parameter;
      }
      copy[block] = normalizedBlock;
    }
    return JSON.stringify(copy);
  };

  if (withoutParameters(previous) !== withoutParameters(next)) return null;

  const changes: HistoryParamChange[] = [];
  for (const block of HISTORY_SYNC_BLOCKS) {
    const previousBlock = previous[block];
    const nextBlock = next[block];
    const previousParams =
      block === "ir"
        ? previousBlock?.cabinetParameter
        : previousBlock?.parameter;
    const nextParams =
      block === "ir" ? nextBlock?.cabinetParameter : nextBlock?.parameter;

    for (const param of new Set([
      ...Object.keys(previousParams ?? {}),
      ...Object.keys(nextParams ?? {}),
    ])) {
      const previousValue = previousParams?.[param];
      const value = nextParams?.[param];
      if (previousValue === value) continue;
      if (typeof value !== "number") return null;
      changes.push({ block, param, value });
    }
  }

  return changes.length === 1 ? changes[0] : null;
}

export class JsonLoaderController {
  private initial = this.resolveInitialState();

  history = createJsonHistory(this.initial.json, this.initial.baseline);

  presets = new JsonPresetController();
  selectedBlock = $state<EffectBlock | null>(null);

  private lastPersistedJson: string | null = this.initial.json;
  private lastPersistedName: string | null = this.initial.presetName;
  private lastPersistedPresetId: string | null = this.initial.presetId;

  constructor() {
    if (this.initial.presetName) {
      this.presets.presetNameInput = this.initial.presetName;
    }
    // Treat the resolved starting point as already persisted, so an untouched
    // editor does not rewrite the draft on every mount.
    this.lastPersistedName = this.presets.presetNameInput;
    this.lastPersistedPresetId = this.presets.selectedPresetId;
  }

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

  get jsonText() {
    return this.history.value;
  }

  set jsonText(value: string) {
    this.history.value = value;
    mg30Store.liveCCEnabled = false;
  }

  isModifiedFromBaseline = $derived(this.history.isModifiedFromBaseline);
  canUndo = $derived(this.history.canUndo);
  canRedo = $derived(this.history.canRedo);
  canReset = $derived(
    this.isModifiedFromBaseline || this.canUndo || this.canRedo,
  );
  canLoadToDevice = $derived(
    mg30Store.isConnected &&
      mg30Store.appState !== "loading" &&
      !this.warningState.message,
  );

  mount() {
    this.presets.mount();
    // Keep the patch bar coherent when a draft was restored: if it still
    // belongs to a saved preset, select that preset instead of "Default".
    if (
      this.initial.presetId &&
      this.presets.savedPresets.some(
        (preset) => preset.id === this.initial.presetId,
      )
    ) {
      this.presets.selectedPresetId = this.initial.presetId;
    }
  }

  /**
   * Mirrors the editor into durable storage so navigating between pages, or
   * closing the app, cannot silently discard unsaved work.
   */
  persistDraft() {
    const json = this.jsonText;
    const presetName = this.presets.presetNameInput;
    const presetId = this.presets.selectedPresetId;

    if (
      json === this.lastPersistedJson &&
      presetName === this.lastPersistedName &&
      presetId === this.lastPersistedPresetId
    ) {
      return;
    }

    const saved = saveEditorDraft({
      json,
      baseline: this.history.baseline,
      presetId,
      presetName,
    });
    if (saved) {
      this.lastPersistedJson = json;
      this.lastPersistedName = presetName;
      this.lastPersistedPresetId = presetId;
    }
  }

  syncActivePreset() {
    if (this.warningState.parsedConfig) {
      mg30Store.setActivePreset(
        this.warningState.parsedConfig,
        this.presets.presetNameInput,
        "editor",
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

  /**
   * A draft only wins when it is newer than a patch pushed in from outside the
   * editor (preset preview/load, AI generation), so those still take precedence.
   */
  private resolveInitialState(): {
    json: string;
    baseline: string;
    presetId: string;
    presetName: string;
  } {
    const draft = loadEditorDraft();
    if (draft && draft.savedAt > mg30Store.activeConfigUpdatedAt) {
      return {
        json: draft.json,
        baseline: draft.baseline,
        presetId: draft.presetId,
        presetName: draft.presetName,
      };
    }
    const json = this.resolveInitialJsonText();
    return { json, baseline: json, presetId: "", presetName: "" };
  }

  // --- Undo / Redo / Baseline ---

  setJsonWithHistory(nextJson: string) {
    this.history.setJsonWithHistory(nextJson);
  }

  setNewPresetBaseline(nextJson: string) {
    this.history.setNewPresetBaseline(nextJson);
  }

  commitManualTextareaSnapshot() {
    this.history.commitManualTextareaSnapshot();
  }

  async undo() {
    const previous = this.jsonText;
    const wasLiveCCEnabled = mg30Store.liveCCEnabled;
    this.history.undo();
    if (this.jsonText !== previous && wasLiveCCEnabled) {
      await this.syncHistoryStateToDevice(previous);
    }
  }

  async redo() {
    const previous = this.jsonText;
    const wasLiveCCEnabled = mg30Store.liveCCEnabled;
    this.history.redo();
    if (this.jsonText !== previous && wasLiveCCEnabled) {
      await this.syncHistoryStateToDevice(previous);
    }
  }

  private async syncHistoryStateToDevice(previousJson: string) {
    const config = parseCleanMG30Config(this.jsonText);
    if (!config) {
      mg30Store.liveCCEnabled = false;
      mg30Store.status = "❌ Cannot sync invalid JSON to MG-30";
      return;
    }

    const previousConfig = parseCleanMG30Config(previousJson);
    if (previousConfig) {
      const paramChange = findSingleHistoryParamChange(
        previousConfig,
        config,
      );
      if (paramChange) {
        const blockConfig = config[paramChange.block];
        const modelName = getBlockModelName(
          paramChange.block,
          blockConfig,
        );
        if (modelName) {
          mg30Store.setBlockParam(
            paramChange.block,
            modelName,
            paramChange.param,
            paramChange.value,
            getModelSourceBlock(paramChange.block, blockConfig),
          );
          return;
        }
      }
    }

    await mg30Store.syncConfigToDevice(config);
  }

  async resetToPresetBaseline() {
    this.history.resetToBaseline();
    const label = this.presets.presetNameInput.trim() || "current preset";
    const config = parseCleanMG30Config(this.history.baseline);
    if (!config) {
      mg30Store.liveCCEnabled = false;
      mg30Store.status = `↺ Reset "${label}" in the editor`;
      return;
    }
    if (!mg30Store.isConnected) {
      mg30Store.liveCCEnabled = false;
      mg30Store.status = `↺ Reset "${label}" in the editor. Connect MG-30 to reload it.`;
      return;
    }

    const loaded = await mg30Store.loadPresetToDevice(config, label, {
      completionDelayMs: 0,
    });
    if (loaded) mg30Store.status = `✅ Reloaded "${label}" to MG-30`;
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
      void this.undo();
    } else if (
      (isMod && event.key.toLowerCase() === "y") ||
      (isMod && event.shiftKey && event.key.toLowerCase() === "z")
    ) {
      event.preventDefault();
      void this.redo();
    }
  }

  // --- Paste Handling ---

  handlePaste(event: ClipboardEvent) {
    const pastedText = event.clipboardData?.getData("text") ?? "";
    if (!pastedText) return;

    const result = resolveJsonEditorPaste(
      pastedText,
      isMG30FullConfigLike,
    );
    if (result.kind === "extracted") {
      const { payload: extracted } = result;
      event.preventDefault();
      if (extracted.presetName) {
        this.presets.presetNameInput = extracted.presetName;
      }
      if (extracted.formattedJson) {
        this.presets.selectedPresetId = "";
        mg30Store.liveCCEnabled = false;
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

    if (result.kind === "formatted") {
      this.presets.selectedPresetId = "";
      mg30Store.liveCCEnabled = false;
      this.setNewPresetBaseline(result.json);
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

  changeBlockParam(
    block: EffectBlock,
    paramKey: string,
    rawValue: number,
    recordHistory = true,
  ) {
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
    if (recordHistory) {
      this.commitConfigUpdate(nextConfig);
    } else {
      this.history.value = JSON.stringify(nextConfig, null, 4);
    }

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

  commitSliderHistory() {
    this.history.commitManualTextareaSnapshot();
  }

  async loadToDevice() {
    if (!this.canLoadToDevice || !this.warningState.parsedConfig) return;
    const config = this.warningState.parsedConfig;
    const loaded = await mg30Store.loadPresetToDevice(
      config,
      this.presets.presetNameInput,
      {
        completionDelayMs: 1500,
      },
    );
    if (loaded) this.setNewPresetBaseline(JSON.stringify(config, null, 4));
  }

  // --- Preset Library Actions ---

  selectPreset(presetId: string) {
    this.presets.selectPreset(presetId);
  }

  previewSelectedPreset() {
    this.presets.previewSelectedPreset((json) =>
      this.setNewPresetBaseline(json),
    );
  }

  async loadSelectedPreset() {
    await this.presets.loadSelectedPreset((json) =>
      this.setNewPresetBaseline(json),
    );
  }

  saveCurrentPreset() {
    this.presets.saveCurrentPreset(
      this.warningState.parsedConfig,
      !!this.warningState.message,
      (json) => this.setNewPresetBaseline(json),
    );
  }

  deleteSelectedPreset(presetId = this.presets.selectedPresetId) {
    this.presets.deletePreset(presetId);
  }

  async exportJson() {
    await this.presets.exportJson(
      this.warningState.parsedConfig,
      !!this.warningState.message,
    );
  }

  async importFile(file: File) {
    await this.presets.importFile(file, (json) =>
      this.setNewPresetBaseline(json),
    );
  }
}
