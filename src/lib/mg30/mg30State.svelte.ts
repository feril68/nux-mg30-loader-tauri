import { MG30Controller } from "./MG30Controller";
import { MG30_MESSAGES } from "./constants";
import type { EffectBlock, MG30FullConfig } from "./types/mg30";
import { saveGeneratedJsonOutput } from "../ai/storage";

export type AppState = "initializing" | "ready" | "loading";

class MG30Store {
  appState = $state<AppState>("initializing");
  status = $state<string>(MG30_MESSAGES.searching);
  isConnected = $state<boolean>(false);
  isResettingBypass = $state<boolean>(false);

  activeConfig = $state<MG30FullConfig | null>(null);
  activePresetName = $state<string>("starlift-clean");

  private controller = new MG30Controller();
  private isConnecting = false;

  setActivePreset(config: MG30FullConfig, name?: string) {
    this.activeConfig = JSON.parse(JSON.stringify(config)) as MG30FullConfig;
    if (name !== undefined && name.trim()) {
      this.activePresetName = name.trim();
    }
    saveGeneratedJsonOutput(JSON.stringify(config, null, 2));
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

  setBlockModel(
    block: EffectBlock,
    modelName: string,
    modelSourceBlock: EffectBlock = block,
  ) {
    if (!this.isConnected) return;
    this.controller.setBlockModel(block, modelName, modelSourceBlock);
  }

  setBlockParam(
    block: EffectBlock,
    model: string,
    param: string,
    rawValue: number | string,
    modelSourceBlock: EffectBlock = block,
  ) {
    if (!this.isConnected) return;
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
}

export const mg30Store = new MG30Store();
