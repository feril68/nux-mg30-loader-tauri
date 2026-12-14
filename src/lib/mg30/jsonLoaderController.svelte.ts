import type { EffectBlock } from "$lib/mg30/types/mg30";
import { DEFAULT_MG30_CONFIG } from "$lib/mg30/constants/defaults";
import { getBlockModelName } from "$lib/mg30/blockHelpers";
import { DEFAULT_MG30_CHAIN } from "$lib/mg30/configMutations";
import { formatPastedJsonIf } from "$lib/json/paste";
import { resolveJsonEditorPaste } from "$lib/json/editorPaste";
import { isMG30FullConfigLike, parseCleanMG30Config } from "$lib/mg30/mg30JsonValidation";
import {
  loadGeneratedJsonOutput,
  saveAdditionalInfo,
  saveGeneratedJsonOutput,
} from "$lib/ai/storage";
import { mg30Store } from "$lib/mg30/mg30State.svelte";
import { BLOCK_LABELS, CC_MAPPING_DICT, MODEL_BASE_DICT } from "$lib/mg30/constants";
import { createJsonHistory } from "$lib/mg30/jsonHistory.svelte";
import { presetLibrary } from "$lib/mg30/presetLibraryStore.svelte";
import { loadEditorDraft, saveEditorDraft, type EditorDraft } from "$lib/mg30/draftStorage";
import { evaluateEditorJson } from "$lib/mg30/editor/editorJson";
import { findSingleParamChange } from "$lib/mg30/editor/paramDiff";
import { getModelSourceBlock } from "$lib/mg30/swap";
import { BlockEditorController } from "$lib/mg30/editor/blockEditorController.svelte";
import { isRecentEcho } from "$lib/mg30/core/echoGuard";
import { parseIncomingMessage, resolveDeviceChange } from "$lib/mg30/core/incomingCc";
import { startDeviceListener } from "$lib/mg30/midiInput";
import {
  identifyPedalPreset,
  readEditBufferSnapshot,
  savePatchToCurrentPreset,
} from "$lib/mg30/devicePresets";
import { resolveModelSelection } from "$lib/mg30/midiMapping";
import { splitPatchDocument, stripAdditionalInfo } from "$lib/mg30/patchDocument";
import { loadAdditionalInfo } from "$lib/ai/storage";
import { composePresetName, followsNameConvention, type PresetMeta } from "$lib/mg30/presetLibrary";
import { analyzePreset, applySafety, describeChanges } from "$lib/ai/presetSafety";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

/** Coalescing window for draft writes while the user types or drags. */
const DRAFT_WRITE_DELAY_MS = 250;

/** How often live CC checks that the pedal still holds the edited patch. */
const SYNC_CHECK_INTERVAL_MS = 2500;

/** The pedal is not judged this soon after the app itself sent something. */
const SYNC_QUIET_MS = 1200;

/** A suspected mismatch is re-read after this pause before acting on it. */
const SYNC_CONFIRM_DELAY_MS = 350;

/** Block key to its switch CC slot, for comparing against the pedal. */
const BLOCK_SLOT_ENTRIES = Object.entries(CC_MAPPING_DICT.select) as Array<[EffectBlock, number]>;

/** Human-readable model name for a raw block-switch slot value. */
function describeSlotValue(block: EffectBlock, value: number): string {
  const index = (value & 0x3f) - 1;
  const names =
    block === "ir"
      ? Object.keys(MODEL_BASE_DICT.ir.irCabinet)
      : Object.keys((MODEL_BASE_DICT[block] as Record<string, unknown>) ?? {});
  const name = names[index] ?? `model ${index + 1}`;
  return value >= 0x40 ? `${name} (bypassed)` : name;
}

/** A burst of pedal edits becomes one undo step once the stream goes quiet. */
const DEVICE_SNAPSHOT_DELAY_MS = 500;

/**
 * Page controller for the JSON loader.
 *
 * It owns the editor document (text, history, draft persistence, import/paste,
 * device loading) and delegates: JSON evaluation to `editorJson`, block edits
 * to `BlockEditorController`, and preset state to the shared `presetLibrary`
 * store. Keep it at that level — new behaviour usually belongs in one of those.
 */
export class JsonLoaderController {
  private initial = this.resolveInitialState();

  history = createJsonHistory(this.initial.json, this.initial.baseline);

  /** Chain/block edits: model swaps, knobs, IR mics, reorder. */
  blocks = new BlockEditorController({
    currentConfig: () => this.warningState.parsedConfig,
    commitConfig: (config) => this.setJsonWithHistory(JSON.stringify(config, null, 4)),
    stageConfig: (config) => {
      this.history.value = JSON.stringify(config, null, 4);
    },
    commitSliderSnapshot: () => this.history.commitManualTextareaSnapshot(),
  });

  selectedBlock = $state<EffectBlock | null>(null);

  warningState = $derived(evaluateEditorJson(this.jsonText));

  private lastPersistedJson: string | null = this.initial.json;
  private lastPersistedName: string | null = this.initial.presetName;
  private lastPersistedPresetId: string | null = this.initial.presetId;
  private lastPersistedNotes: string | null = this.initial.notes;
  private pendingDraft: Omit<EditorDraft, "savedAt"> | null = null;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private deviceSnapshotTimer: ReturnType<typeof setTimeout> | null = null;
  private stopDeviceListener: (() => void) | null = null;
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private isSavingToPedal = false;
  private disposed = false;

  constructor() {
    if (this.initial.presetName) {
      presetLibrary.presetNameInput = this.initial.presetName;
    }
    if (this.initial.notes) {
      mg30Store.setActiveAdditionalInfo(this.initial.notes);
    }
    // Treat the resolved starting point as already persisted, so an untouched
    // editor does not rewrite the draft on every mount.
    this.lastPersistedName = presetLibrary.presetNameInput;
    this.lastPersistedPresetId = presetLibrary.selectedPresetId;
    this.lastPersistedNotes = mg30Store.activeAdditionalInfo;
  }

  get jsonText() {
    return this.history.value;
  }

  set jsonText(value: string) {
    this.history.value = value;
    mg30Store.liveCCEnabled = false;
  }

  /** Markdown notes for the active patch; they live beside the JSON, not inside it. */
  get notes() {
    return mg30Store.activeAdditionalInfo;
  }

  set notes(value: string) {
    mg30Store.setActiveAdditionalInfo(value);
    this.persistDraft();
  }

  isModifiedFromBaseline = $derived(this.history.isModifiedFromBaseline);
  canUndo = $derived(this.history.canUndo);
  canRedo = $derived(this.history.canRedo);
  canReset = $derived(this.isModifiedFromBaseline || this.canUndo || this.canRedo);
  canLoadToDevice = $derived(
    mg30Store.isConnected && mg30Store.appState !== "loading" && !this.warningState.message,
  );

  chainBlocks = $derived<EffectBlock[]>(
    this.warningState.parsedConfig?.chainOrder?.length
      ? this.warningState.parsedConfig.chainOrder
      : DEFAULT_MG30_CHAIN,
  );

  async mount() {
    await presetLibrary.mount();

    if (presetLibrary.loadWarning) {
      mg30Store.notify("warning", presetLibrary.loadWarning);
    }

    // Keep the patch bar coherent when a draft was restored: if it still
    // belongs to a saved preset, select that preset instead of "Default".
    if (this.initial.presetId && presetLibrary.findById(this.initial.presetId)) {
      presetLibrary.selectedPresetId = this.initial.presetId;
    }

    await this.listenToDevice();
    this.startSyncWatchdog();
  }

  /** Follows changes made on the pedal itself (see `handleDeviceMessage`). */
  private async listenToDevice() {
    if (this.stopDeviceListener) return;

    this.stopDeviceListener = await startDeviceListener((bytes) => this.handleDeviceMessage(bytes));
  }

  /**
   * The pedal reports its state as CCs. Applying them keeps the editor honest
   * when the user turns a knob or changes a model on the unit.
   *
   * Ignored on purpose: while live CC is off (the pedal is not mirroring this
   * document, so its state must not overwrite it), during a load (its replies
   * would race the patch being written), and for echoes of our own writes.
   */
  handleDeviceMessage(bytes: number[]) {
    if (this.disposed) return;
    if (!mg30Store.isConnected || !mg30Store.liveCCEnabled) return;
    if (mg30Store.appState === "loading") return;

    const event = parseIncomingMessage(bytes);

    if (!event || event.kind !== "cc") return;
    if (isRecentEcho(event.cc, event.value)) return;

    const change = resolveDeviceChange(event.cc, event.value, this.warningState.parsedConfig);
    if (!change) return;

    // A block model that contradicts the editor means the pedal loaded another
    // preset on its own. Mirroring that would silently replace the patch being
    // edited, so the live-CC contract is paused and the user decides.
    if (change.kind === "model" && this.pedalDiverged(change.block, change.modelName)) {
      this.pauseLiveCCForExternalPreset();
      return;
    }

    this.applyDeviceChange(change);
  }

  private pedalDiverged(block: EffectBlock, pedalModel: string): boolean {
    const config = this.warningState.parsedConfig;
    if (!config) return false;

    const editorModel = getBlockModelName(block, config[block]);
    return editorModel !== pedalModel;
  }

  /**
   * Live CC only makes sense while the pedal holds the patch in the editor.
   * Nothing in the protocol announces "the user footswitched", so the pedal's
   * block models are re-read on a timer and compared against the document.
   */
  async checkPedalSync() {
    if (this.disposed || this.isSavingToPedal) return;
    if (!mg30Store.isConnected) return;
    if (mg30Store.appState !== "ready") return;

    const snapshot = await this.readPedalSnapshot();
    if (!snapshot) return;

    // The name is useful even when live CC is off: it says what the pedal holds.
    mg30Store.setPedalPresetName(snapshot.name);

    if (!mg30Store.liveCCEnabled) return;

    const config = this.warningState.parsedConfig;
    if (!config) return;

    // Do not judge the pedal while the app's own writes are still settling.
    if (Date.now() - mg30Store.lastMidiActivityAt < SYNC_QUIET_MS) return;

    const first = this.findSlotMismatch(snapshot.slots, config);
    if (!first) return;

    // Confirm with a second read: the pedal may have been mid-update when the
    // first one arrived, which would otherwise pause live CC for no reason.
    await new Promise((resolve) => setTimeout(resolve, SYNC_CONFIRM_DELAY_MS));
    if (this.disposed || !mg30Store.liveCCEnabled) return;

    const second = await this.readPedalSnapshot();
    if (!second) return;

    const confirmed = this.findSlotMismatch(second.slots, config);
    if (!confirmed) return;

    this.pauseLiveCCForExternalPreset(
      `${BLOCK_LABELS[confirmed.block]} is "${confirmed.actualName}" on the pedal but "${confirmed.expectedName}" in the editor`,
    );
  }

  /** Reads what the pedal has open and publishes its preset name. */
  private async readPedalSnapshot(): Promise<{ slots: number[]; name: string } | null> {
    try {
      return await readEditBufferSnapshot();
    } catch {
      // A slow or busy pedal is not evidence of anything.
      return null;
    }
  }

  /** Returns the first block where the pedal contradicts the document. */
  private findSlotMismatch(
    pedalSlots: number[],
    config: MG30FullConfig,
  ): { block: EffectBlock; expectedName: string; actualName: string } | null {
    if (!Array.isArray(pedalSlots) || pedalSlots.length === 0) return null;

    for (const [block, slotValue] of BLOCK_SLOT_ENTRIES) {
      const modelName = getBlockModelName(block, config[block]);
      if (!modelName) continue;

      const sourceBlock = getModelSourceBlock(block, config[block]);
      const expected = resolveModelSelection(
        block,
        modelName,
        sourceBlock,
        config[block]?.bypass === true,
      );
      if (!expected) continue;

      const actual = pedalSlots[slotValue] ?? 0;
      if (actual !== expected.value) {
        return {
          block,
          expectedName: modelName,
          actualName: describeSlotValue(block, actual),
        };
      }
    }

    return null;
  }

  private startSyncWatchdog() {
    if (this.syncTimer) return;
    this.syncTimer = setInterval(() => void this.checkPedalSync(), SYNC_CHECK_INTERVAL_MS);
  }

  private pauseLiveCCForExternalPreset(detail?: string) {
    mg30Store.liveCCEnabled = false;
    mg30Store.notify(
      "warning",
      "The MG-30 no longer matches this patch, so live CC was paused. Use LOAD TO DEVICE to take over again." +
        (detail ? ` (${detail})` : ""),
    );
  }

  private applyDeviceChange(change: ReturnType<typeof resolveDeviceChange>) {
    const config = this.warningState.parsedConfig;
    if (!change || !config) return;

    const next: MG30FullConfig = structuredClone(config);

    if (change.kind === "focus") {
      // Same block the pedal is showing, without echoing the focus back to it.
      this.selectBlock(change.block, "device");
      return;
    }

    if (change.kind === "model") {
      next[change.block] = {
        ...(next[change.block] ?? {}),
        name: change.modelName,
        bypass: change.bypassed,
      };
    } else if (change.kind === "param") {
      const block = next[change.block] ?? {};
      block.parameter = { ...(block.parameter ?? {}), [change.param]: change.value };
      next[change.block] = block;
    } else {
      const ir = next.ir ?? {};
      ir.micConfig = { ...(ir.micConfig ?? {}), [change.param]: change.value };
      next.ir = ir;
    }

    this.history.value = JSON.stringify(next, null, 4);
    this.persistDraft();
    this.scheduleDeviceSnapshot();
  }

  private scheduleDeviceSnapshot() {
    if (this.deviceSnapshotTimer) clearTimeout(this.deviceSnapshotTimer);
    this.deviceSnapshotTimer = setTimeout(() => {
      this.deviceSnapshotTimer = null;
      this.commitManualTextareaSnapshot();
    }, DEVICE_SNAPSHOT_DELAY_MS);
  }

  /**
   * Schedules the editor into durable storage so navigating between pages, or
   * closing the app, cannot silently discard unsaved work. Writes are coalesced
   * so dragging a slider does not hit storage on every frame; call
   * `flushDraft()` to write a pending change immediately.
   */
  persistDraft() {
    const json = this.jsonText;
    const presetName = presetLibrary.presetNameInput;
    const presetId = presetLibrary.selectedPresetId;
    const notes = mg30Store.activeAdditionalInfo;

    if (
      json === this.lastPersistedJson &&
      presetName === this.lastPersistedName &&
      presetId === this.lastPersistedPresetId &&
      notes === this.lastPersistedNotes
    ) {
      return;
    }

    this.pendingDraft = {
      json,
      baseline: this.history.baseline,
      presetId,
      presetName,
      notes,
    };

    if (this.draftTimer !== null) return;
    this.draftTimer = setTimeout(() => this.flushDraft(), DRAFT_WRITE_DELAY_MS);
  }

  /** Writes any pending draft immediately (editor blur, navigation, close). */
  flushDraft() {
    if (this.draftTimer !== null) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
    }

    const draft = this.pendingDraft;
    if (!draft) return;
    this.pendingDraft = null;

    if (saveEditorDraft(draft)) {
      this.lastPersistedJson = draft.json;
      this.lastPersistedName = draft.presetName;
      this.lastPersistedPresetId = draft.presetId;
      this.lastPersistedNotes = draft.notes ?? "";
    }
  }

  syncActivePreset() {
    if (this.warningState.parsedConfig) {
      mg30Store.setActivePreset(
        this.warningState.parsedConfig,
        presetLibrary.presetNameInput,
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
    notes: string;
  } {
    const draft = loadEditorDraft();
    if (draft && draft.savedAt > mg30Store.activeConfigUpdatedAt) {
      // Older drafts kept the AI notes inside the JSON: pull them out.
      const parts = splitPatchDocument(draft.json);
      return {
        json: parts.json,
        baseline: splitPatchDocument(draft.baseline).json,
        presetId: draft.presetId,
        presetName: draft.presetName,
        notes: draft.notes || parts.notes || loadAdditionalInfo(),
      };
    }
    const json = this.resolveInitialJsonText();
    const parts = splitPatchDocument(json);
    return {
      json: parts.json,
      baseline: parts.json,
      presetId: "",
      presetName: "",
      // Notes carried inside an older document become the editor's notes.
      notes: mg30Store.activeAdditionalInfo || parts.notes || loadAdditionalInfo(),
    };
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
      mg30Store.notify("error", "Cannot sync invalid JSON to the MG-30");
      return;
    }

    const previousConfig = parseCleanMG30Config(previousJson);
    if (previousConfig) {
      const paramChange = findSingleParamChange(previousConfig, config);
      if (paramChange) {
        const blockConfig = config[paramChange.block];
        const modelName = getBlockModelName(paramChange.block, blockConfig);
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
    const label = presetLibrary.presetNameInput.trim() || "current preset";
    const config = parseCleanMG30Config(this.history.baseline);
    if (!config) {
      mg30Store.liveCCEnabled = false;
      mg30Store.notify("info", `Reset "${label}" in the editor`);
      return;
    }
    if (!mg30Store.isConnected) {
      mg30Store.liveCCEnabled = false;
      mg30Store.notify(
        "warning",
        `Reset "${label}" in the editor. Connect the MG-30 to reload it.`,
      );
      return;
    }

    const loaded = await mg30Store.loadPresetToDevice(config, label, {
      completionDelayMs: 0,
    });
    if (loaded) {
      mg30Store.notify("success", `Reloaded "${label}" to the MG-30`);
    }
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

    const result = resolveJsonEditorPaste(pastedText, isMG30FullConfigLike);
    if (result.kind === "extracted") {
      const { payload: extracted } = result;
      event.preventDefault();
      if (extracted.presetName) {
        presetLibrary.presetNameInput = extracted.presetName;
      }
      if (extracted.formattedJson) {
        presetLibrary.selectedPresetId = "";
        mg30Store.liveCCEnabled = false;
        this.setNewPresetBaseline(extracted.formattedJson);
        saveGeneratedJsonOutput(extracted.formattedJson);
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes);
        }
        mg30Store.notify(
          "success",
          extracted.notes
            ? "Extracted JSON and saved the tone reasoning to the patch notes"
            : "Extracted and formatted JSON from the chat reply",
        );
      } else {
        this.setJsonWithHistory(extracted.rawJson);
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes);
        }
        mg30Store.notify("warning", "Extracted a JSON block, check the syntax warnings");
      }
      return;
    }

    if (result.kind === "formatted") {
      presetLibrary.selectedPresetId = "";
      mg30Store.liveCCEnabled = false;
      this.setNewPresetBaseline(result.json);
      event.preventDefault();
      return;
    }

    setTimeout(() => this.tryFormatEditorJson(), 0);
  }

  // --- Device Actions ---

  async loadToDevice() {
    if (!this.canLoadToDevice || !this.warningState.parsedConfig) return;
    const config = this.warningState.parsedConfig;
    const loaded = await mg30Store.loadPresetToDevice(config, presetLibrary.presetNameInput, {
      completionDelayMs: 200,
    });
    if (loaded) this.setNewPresetBaseline(JSON.stringify(config, null, 4));
  }

  // --- Preset Library Actions ---

  selectPreset(presetId: string) {
    presetLibrary.selectPreset(presetId);
  }

  /** Starts a fresh preset: the next SAVE creates one instead of revising. */
  startNewPreset() {
    presetLibrary.startNewPreset();
    mg30Store.notify("info", "Name the preset, then choose SAVE in the patch bar.");
  }

  /**
   * Opens a block editor (or closes it with `null`). Opening also moves the
   * pedal's display to that block, so the hardware screen shows what is being
   * edited while live CC is on. A focus reported *by* the pedal must not be
   * echoed straight back to it.
   */
  selectBlock(block: EffectBlock | null, source: "user" | "device" = "user") {
    this.selectedBlock = block;
    if (block && source === "user") {
      mg30Store.focusBlockOnDevice(block);
    }
  }

  private prepareSelection() {
    const selection = presetLibrary.selection;
    if (!selection) return null;
    const { config, notes } = stripAdditionalInfo(selection.config);
    presetLibrary.presetNameInput = selection.name;
    this.setNewPresetBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(
      config,
      selection.name,
      "external",
      selection.additionalInfo ?? notes,
    );
    return selection;
  }

  previewSelectedPreset() {
    const selection = this.prepareSelection();
    if (!selection) return;
    mg30Store.liveCCEnabled = false;
    mg30Store.notify("info", `Previewing "${selection.name}". Load to device to enable LIVE CC.`);
  }

  async loadSelectedPreset() {
    const selection = this.prepareSelection();
    if (!selection) return;
    if (!mg30Store.isConnected) {
      mg30Store.liveCCEnabled = false;
      mg30Store.notify("warning", `Previewing "${selection.name}". Connect the MG-30 to load it.`);
      return;
    }
    await mg30Store.loadPresetToDevice(selection.config, selection.name, {
      completionDelayMs: 200,
    });
  }

  /** True when the name still has to be set through the name dialog. */
  needsNameSetup = $derived(!followsNameConvention(presetLibrary.presetNameInput));

  async saveCurrentPreset(meta?: PresetMeta) {
    if (meta) {
      presetLibrary.presetNameInput = composePresetName(meta);
    }
    const config = this.warningState.parsedConfig;
    if (!config) {
      mg30Store.notify("warning", "Fix JSON errors before saving the preset");
      return;
    }

    const result = await presetLibrary.savePreset(config, this.notes);
    if (!result.ok) {
      mg30Store.notify(
        "warning",
        result.reason === "name-taken"
          ? `A preset called "${result.existingName}" already exists. Select it to overwrite, or use another name.`
          : `The library is full (${result.limit} presets). Delete one or export a backup first.`,
      );
      return;
    }

    this.setNewPresetBaseline(JSON.stringify(config, null, 4));
    mg30Store.setActivePreset(config, result.name);

    if (result.warning) {
      mg30Store.notify(
        "warning",
        `Saved "${result.name}" for this session, but the library file could not be written (${result.warning}). Use BACKUP in the patch list to export it now.`,
      );
      return;
    }

    mg30Store.notify("success", `Saved "${result.name}"`);
  }

  async deleteSelectedPreset(presetId: string = presetLibrary.selectedPresetId) {
    if (!presetId) return;
    const report = await presetLibrary.deletePreset(presetId);
    if (!report.ok) {
      mg30Store.notify(
        "warning",
        `Deleted the preset here, but the library file could not be written (${report.message}).`,
      );
      return;
    }
    mg30Store.notify("info", "Deleted preset from library");
  }

  /** Writes the whole library to a backup file the user can keep elsewhere. */
  async backupLibrary() {
    try {
      const { path, count } = await presetLibrary.backupLibrary();
      mg30Store.notify(
        "success",
        `Exported ${count} ${count === 1 ? "preset" : "presets"} to ${path}`,
      );
    } catch (err) {
      mg30Store.notify(
        "error",
        `Backup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async restoreLibrary(file: File) {
    try {
      const { added, updated, report } = await presetLibrary.restoreLibrary(file);
      if (!report.ok) {
        mg30Store.notify(
          "warning",
          `Restored ${added + updated} presets here, but the library file could not be written (${report.message}).`,
        );
        return;
      }
      mg30Store.notify(
        "success",
        `Restored ${added} new and ${updated} updated ${added + updated === 1 ? "preset" : "presets"}`,
      );
    } catch (err) {
      mg30Store.notify(
        "error",
        `Restore failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Which preset the pedal has open, shown in the save dialog before writing. */
  async identifyPedalPreset() {
    if (!mg30Store.isConnected) {
      throw new Error("Connect the MG-30 to save to it.");
    }
    return await identifyPedalPreset();
  }

  /** Saves the patch into the preset the pedal has open, renaming it too. */
  async saveToPedal(name: string) {
    if (!mg30Store.isConnected) {
      throw new Error("Connect the MG-30 to save to it.");
    }

    this.isSavingToPedal = true;
    try {
      const result = await savePatchToCurrentPreset({
        name,
        onProgress: (message) => mg30Store.notify("info", message),
      });

      if (result.verified) {
        mg30Store.notify("success", `Saved "${result.name}" to preset ${result.program}.`);
        // The app keeps its own name; only the pedal copy is renamed.
        mg30Store.setPedalPresetName(result.name);
        this.setNewPresetBaseline(JSON.stringify(this.warningState.parsedConfig ?? {}, null, 4));
      } else {
        mg30Store.notify(
          "warning",
          `Wrote "${result.name}" to preset ${result.program}, but reading it back did not match.`,
        );
      }

      return result;
    } finally {
      this.isSavingToPedal = false;
    }
  }

  /**
   * Stops everything this controller started. A page left behind must not keep
   * checking the pedal: its document is stale, and that check would pause live
   * CC for whatever page mounted next.
   */
  dispose() {
    this.disposed = true;

    if (this.syncTimer !== null) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.draftTimer !== null) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
    }
    if (this.deviceSnapshotTimer !== null) {
      clearTimeout(this.deviceSnapshotTimer);
      this.deviceSnapshotTimer = null;
    }

    this.stopDeviceListener?.();
    this.stopDeviceListener = null;
  }

  /** Read-only tone-safety view of the current patch, for the editor chip. */
  safetyReport = $derived(
    this.warningState.parsedConfig ? analyzePreset(this.warningState.parsedConfig) : null,
  );

  get safetyIssues() {
    return this.safetyReport?.issues ?? [];
  }

  /** True when applying the repairs would actually change something. */
  get canApplySafetyFixes() {
    return this.safetyIssues.some((issue) => issue.severity === "repair");
  }

  /** One-line warning for the save dialog, or null when the patch looks safe. */
  get safetySummary(): string | null {
    const issue = this.safetyIssues.find((entry) => entry.severity === "repair");
    return issue ? issue.message : null;
  }

  /** Applies the repairs to the editor document as one undoable step. */
  applySafetyFixes() {
    const config = this.warningState.parsedConfig;
    if (!config) return;

    const { config: repaired, report } = applySafety(config, { mode: "repair" });
    if (report.changes.length === 0) {
      mg30Store.notify("info", "Nothing to fix: this patch already leaves headroom.");
      return;
    }

    this.setJsonWithHistory(JSON.stringify(repaired, null, 4));
    if (mg30Store.liveCCEnabled) {
      void mg30Store.syncConfigToDevice(repaired);
    }
    mg30Store.notify(
      "success",
      `Applied ${report.changes.length} tone-safety fix${report.changes.length === 1 ? "" : "es"}: ${describeChanges(report.changes)}`,
    );
  }

  async exportJson() {
    const config = this.warningState.parsedConfig;
    if (!config) return;
    try {
      const savedPath = await presetLibrary.exportPreset(config);
      mg30Store.notify("success", `Exported to ${savedPath}`);
    } catch (err) {
      mg30Store.notify(
        "error",
        `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async importFile(file: File) {
    try {
      const { name, config } = await presetLibrary.readImportFile(file);
      const { report } = await presetLibrary.adoptImportedPreset(name, config);
      this.setNewPresetBaseline(JSON.stringify(config, null, 4));
      mg30Store.liveCCEnabled = false;
      mg30Store.setActivePreset(config, name);

      if (!report.ok) {
        mg30Store.notify(
          "warning",
          `Imported "${name}" for preview, but the library file could not be written (${report.message}).`,
        );
        return;
      }

      const importedSafety = analyzePreset(config);
      const repairs = importedSafety.issues.filter((issue) => issue.severity === "repair");
      if (repairs.length > 0) {
        mg30Store.notify(
          "warning",
          `Imported "${name}", but the patch may not sound right: ${repairs[0].message} Open SAFETY in the patch header to review.`,
        );
        return;
      }
      mg30Store.notify("success", `Imported "${name}" for preview`);
    } catch (err) {
      mg30Store.notify("error", err instanceof Error ? err.message : String(err));
    }
  }
}
