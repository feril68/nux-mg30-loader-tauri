import { MG30Controller } from "./MG30Controller";
import { wait } from "$lib/utils/delay";
import { MG30_MESSAGES } from "$lib/mg30/constants";
import type { EffectBlock, MG30FullConfig } from "./types/mg30";
import { saveGeneratedJsonOutput } from "../ai/storage";

export type AppState = "initializing" | "ready" | "loading";

class MG30Store {
  appState = $state<AppState>("initializing");
  status = $state<string>(MG30_MESSAGES.searching);
  isConnected = $state<boolean>(false);
  liveCCEnabled = $state<boolean>(false);
  isResettingBypass = $state<boolean>(false);

  activeConfig = $state<MG30FullConfig | null>(null);
  activePresetName = $state<string>("starlift-clean");
  /** When a patch was pushed in from outside the editor (preset, AI, device). */
  activeConfigUpdatedAt = $state<number>(0);

  private controller = new MG30Controller();
  private isConnecting = false;

  setActivePreset(
    config: MG30FullConfig,
    name?: string,
    source: "external" | "editor" = "external",
  ) {
    this.activeConfig = JSON.parse(JSON.stringify(config)) as MG30FullConfig;
    if (name !== undefined && name.trim()) {
      this.activePresetName = name.trim();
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

  async init() {
    if (this.isConnecting) return;
    this.isConnecting = true;
    this.appState = "initializing";
    this.status = MG30_MESSAGES.searching;

    try {
      await this.controller.init(() => {
        this.isConnected = this.controller.isConnected;
        if (this.isConnected) {
          this.status = MG30_MESSAGES.connected;
          if (this.appState === "initializing") {
            this.appState = "ready";
          }
        } else {
          this.liveCCEnabled = false;
          this.status = MG30_MESSAGES.disconnected;
          if (this.appState !== "loading") {
            this.appState = "initializing";
          }
        }
      });

      this.isConnected = this.controller.isConnected;

      if (this.isConnected) {
        this.status = MG30_MESSAGES.connected;
        this.appState = "ready";
      } else {
        this.liveCCEnabled = false;
        this.status = MG30_MESSAGES.disconnected;
        this.appState = "initializing";
      }
    } finally {
      this.isConnecting = false;
    }
  }

  async loadConfig(config: MG30FullConfig, name?: string) {
    this.setActivePreset(config, name);
    await this.controller.loadConfig(config);
  }

  async syncConfigToDevice(config: MG30FullConfig): Promise<boolean> {
    if (!this.isConnected || !this.liveCCEnabled) {
      if (!this.isConnected) this.liveCCEnabled = false;
      return false;
    }

    try {
      this.appState = "loading";
      this.status = MG30_MESSAGES.sendingToDevice;
      await this.loadConfig(config, this.activePresetName);
      this.appState = "ready";
      this.status = MG30_MESSAGES.connected;
      return true;
    } catch (err) {
      this.appState = "ready";
      this.liveCCEnabled = false;
      this.status = `${MG30_MESSAGES.jsonLoadError}: ${err instanceof Error ? err.message : String(err)}`;
      return false;
    }
  }

  setBlockModel(
    block: EffectBlock,
    modelName: string,
    modelSourceBlock: EffectBlock = block,
  ) {
    if (!this.isConnected || !this.liveCCEnabled) return;
    this.controller.setBlockModel(block, modelName, modelSourceBlock);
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

    const postResetDelayMs = options?.postResetDelayMs ?? 600;
    const completionDelayMs = options?.completionDelayMs ?? 1200;
    const errorPrefix = options?.errorPrefix ?? MG30_MESSAGES.jsonLoadError;

    try {
      this.liveCCEnabled = false;
      this.appState = "loading";
      const resetOk = await this.resetAllBypass();

      if (resetOk && postResetDelayMs > 0) {
        await wait(postResetDelayMs);
      }

      this.status = MG30_MESSAGES.sendingToDevice;
      await this.loadConfig(config, presetName);
      this.status = MG30_MESSAGES.loadSuccess;

      if (completionDelayMs > 0) {
        await wait(completionDelayMs);
      }

      this.appState = "ready";
      this.status = MG30_MESSAGES.connected;
      this.liveCCEnabled = true;
      return true;
    } catch (err) {
      this.appState = "ready";
      this.liveCCEnabled = false;
      this.status = `${errorPrefix}: ${err instanceof Error ? err.message : String(err)}`;
      return false;
    }
  }
}

export const mg30Store = new MG30Store();
