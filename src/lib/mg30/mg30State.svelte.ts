import { MG30Controller } from "./MG30Controller";
import { wait } from "$lib/utils/delay";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import type { Activity, ActivityKind } from "$lib/mg30/activity";
import type { EffectBlock, MG30FullConfig } from "./types/mg30";
import { saveGeneratedJsonOutput } from "../ai/storage";

/** "booting" only covers the first device search; the shell is usable after. */
export type AppState = "booting" | "ready" | "loading";

export type ConnectionState = "searching" | "connected" | "disconnected";

/**
 * A long-running, user-cancellable task (currently AI generation). Device loads
 * are deliberately not cancellable: stopping one half-way would leave the pedal
 * in an unknown state.
 */
export interface CancellableOperation {
  id: number;
  label: string;
  cancelled: boolean;
}

class MG30Store {
  appState = $state<AppState>("booting");
  connection = $state<ConnectionState>("searching");
  /** Latest user-facing message; null when there is nothing to report. */
  activity = $state<Activity | null>(null);
  /** Set while a task offers the user a way out of its busy state. */
  activeOperation = $state<CancellableOperation | null>(null);

  liveCCEnabled = $state<boolean>(false);
  isResettingBypass = $state<boolean>(false);

  /** Name of the preset the pedal reports as open, or null when unknown. */
  pedalPresetName = $state<string | null>(null);

  activeConfig = $state<MG30FullConfig | null>(null);
  activePresetName = $state<string>("starlift-clean");
  /** When a patch was pushed in from outside the editor (preset, AI, device). */
  activeConfigUpdatedAt = $state<number>(0);
  /** Markdown notes for the active patch, kept out of the patch JSON. */
  activeAdditionalInfo = $state<string>("");

  isConnected = $derived(this.connection === "connected");

  /** Timestamp of the last write to the pedal (0 when nothing was sent yet). */
  get lastMidiActivityAt(): number {
    return this.controller.lastSendAt;
  }

  private controller = new MG30Controller();
  private isConnecting = false;
  private operationSequence = 0;

  notify(
    kind: ActivityKind,
    text: string,
    options?: { actionLabel?: string; action?: () => void },
  ) {
    this.activity = { kind, text, at: Date.now(), ...options };
  }

  /** Runs the action offered by the current notice, then clears it. */
  runActivityAction() {
    const action = this.activity?.action;
    this.activity = null;
    action?.();
  }

  dismissActivity() {
    this.activity = null;
  }

  beginOperation(label: string): CancellableOperation {
    const operation: CancellableOperation = {
      id: ++this.operationSequence,
      label,
      cancelled: false,
    };
    this.activeOperation = operation;
    return operation;
  }

  endOperation(operation: CancellableOperation) {
    if (this.activeOperation?.id === operation.id) {
      this.activeOperation = null;
    }
  }

  /**
   * Marks the running operation as abandoned and releases the busy state. The
   * underlying request cannot be aborted; whoever awaited it must check
   * `operation.cancelled` and discard the result.
   */
  cancelActiveOperation(): boolean {
    const operation = this.activeOperation;
    if (!operation) return false;

    operation.cancelled = true;
    this.activeOperation = null;
    this.appState = "ready";
    this.notify("info", "Cancelled. Nothing was changed.");
    return true;
  }

  setActiveAdditionalInfo(info: string) {
    this.activeAdditionalInfo = info;
  }

  setActivePreset(
    config: MG30FullConfig,
    name?: string,
    source: "external" | "editor" = "external",
    additionalInfo?: string,
  ) {
    this.activeConfig = JSON.parse(JSON.stringify(config)) as MG30FullConfig;
    if (name !== undefined && name.trim()) {
      this.activePresetName = name.trim();
    }
    // Notes travel with the patch but never inside its JSON definition.
    if (additionalInfo !== undefined) {
      this.activeAdditionalInfo = additionalInfo;
    }
    if (source === "external") {
      this.markExternalConfigUpdate();
    }
    saveGeneratedJsonOutput(JSON.stringify(config, null, 2));
  }

  /**
   * Records that a patch was produced outside the editor (preset, device load,
   * AI generation) so an older editor draft does not shadow it.
   */
  markExternalConfigUpdate() {
    this.activeConfigUpdatedAt = Date.now();
  }

  private syncConnectionState() {
    const connected = this.controller.isConnected;
    this.connection = connected ? "connected" : "disconnected";
    if (!connected) {
      this.liveCCEnabled = false;
      this.pedalPresetName = null;
      // A reconnected pedal may be showing a different screen than the editor.
      this.controller.resetBlockFocus();
    }
  }

  /** Remembers the preset name the pedal reports, for the status line. */
  setPedalPresetName(name: string | null) {
    this.pedalPresetName = name && name.trim() ? name.trim() : null;
  }

  async init() {
    if (this.isConnecting) return;
    this.isConnecting = true;
    this.connection = "searching";

    try {
      await this.controller.init(() => this.syncConnectionState());
      this.syncConnectionState();
    } catch (err) {
      // A bridge that cannot even be queried is reported as disconnected so the
      // shell shows the offline banner instead of waiting forever.
      this.connection = "disconnected";
      this.notify(
        "error",
        `Could not reach MIDI: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.isConnecting = false;
      // The first search is done either way: an unplugged pedal is a normal
      // state, not a reason to keep the app behind a boot screen.
      this.appState = "ready";
    }
  }

  async loadConfig(config: MG30FullConfig, name?: string) {
    this.setActivePreset(config, name);
    await this.controller.loadConfig(config);
  }

  /**
   * Mirrors the block being edited on the pedal's display. Only meaningful while
   * live CC is on: with live CC off the pedal is not following the editor, so
   * moving its screen would show a patch that is not being sent to it.
   */
  focusBlockOnDevice(block: EffectBlock) {
    if (!this.isConnected || !this.liveCCEnabled) return;
    this.controller.focusBlock(block);
  }

  async syncConfigToDevice(config: MG30FullConfig): Promise<boolean> {
    if (!this.isConnected || !this.liveCCEnabled) {
      if (!this.isConnected) this.liveCCEnabled = false;
      return false;
    }

    try {
      this.appState = "loading";
      this.notify("info", MG30_MESSAGES.sendingToDevice);
      await this.loadConfig(config, this.activePresetName);
      this.appState = "ready";
      return true;
    } catch (err) {
      this.appState = "ready";
      this.liveCCEnabled = false;
      this.notify(
        "error",
        `${MG30_MESSAGES.jsonLoadError}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  setBlockModel(
    block: EffectBlock,
    modelName: string,
    modelSourceBlock: EffectBlock = block,
    bypassed = false,
  ) {
    if (!this.isConnected || !this.liveCCEnabled) return;
    this.controller.setBlockModel(block, modelName, modelSourceBlock, bypassed);
  }

  setBlockParam(
    block: EffectBlock,
    model: string,
    param: string,
    rawValue: number | string,
    modelSourceBlock: EffectBlock = block,
  ) {
    if (!this.isConnected || !this.liveCCEnabled) return;
    this.controller.setParam(block, model, param, rawValue, modelSourceBlock);
  }

  async resetAllBypass(): Promise<boolean> {
    if (!this.isConnected || this.isResettingBypass) return false;
    this.isResettingBypass = true;
    try {
      await this.controller.resetAllBlocksToBypass();
      return true;
    } catch (err) {
      this.notify(
        "error",
        `${MG30_MESSAGES.resetBypassFailed}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    } finally {
      this.isResettingBypass = false;
    }
  }

  async loadPresetToDevice(
    config: MG30FullConfig,
    presetName?: string,
    options?: {
      postResetDelayMs?: number;
      completionDelayMs?: number;
      errorPrefix?: string;
    },
  ): Promise<boolean> {
    if (!this.isConnected) {
      this.liveCCEnabled = false;
      return false;
    }

    // Short settle after the bypass reset, then a brief pause before live CC
    // takes over. The patch itself is already on the wire by then.
    const postResetDelayMs = options?.postResetDelayMs ?? 100;
    const completionDelayMs = options?.completionDelayMs ?? 200;
    const errorPrefix = options?.errorPrefix ?? MG30_MESSAGES.jsonLoadError;

    try {
      this.liveCCEnabled = false;
      this.appState = "loading";
      this.notify("info", MG30_MESSAGES.resettingBypass);
      const resetOk = await this.resetAllBypass();

      // A failed bypass reset (or a pedal that vanished mid-load) aborts the
      // load instead of pushing a patch onto a device in an unknown state.
      if (!resetOk) {
        this.appState = "ready";
        this.liveCCEnabled = false;
        return false;
      }

      if (postResetDelayMs > 0) {
        await wait(postResetDelayMs);
      }

      this.notify("info", MG30_MESSAGES.sendingToDevice);
      await this.loadConfig(config, presetName);
      this.notify("success", MG30_MESSAGES.loadSuccess);

      if (completionDelayMs > 0) {
        await wait(completionDelayMs);
      }

      this.appState = "ready";
      this.liveCCEnabled = true;
      return true;
    } catch (err) {
      this.appState = "ready";
      this.liveCCEnabled = false;
      this.notify("error", `${errorPrefix}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }
}

export const mg30Store = new MG30Store();
