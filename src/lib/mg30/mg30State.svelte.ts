import { MG30Controller } from "./MG30Controller";
import { MG30_MESSAGES } from "./constants";
import type { MG30FullConfig } from "./types/mg30";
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
  private initialized = false;

  setActivePreset(config: MG30FullConfig, name?: string) {
    this.activeConfig = structuredClone(config);
    if (name !== undefined && name.trim()) {
      this.activePresetName = name.trim();
    }
    saveGeneratedJsonOutput(JSON.stringify(config, null, 2));
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;

    await this.controller.init(() => {
      this.isConnected = this.controller.isConnected;
      if (this.isConnected && this.appState === "initializing") {
        this.status = MG30_MESSAGES.connected;
        this.appState = "ready";
      } else if (!this.isConnected) {
        this.status = MG30_MESSAGES.disconnected;
      }
    });

    if (!this.isConnected) {
      this.appState = "ready";
      this.status = MG30_MESSAGES.disconnected;
    }
  }

  async loadConfig(config: MG30FullConfig, name?: string) {
    this.setActivePreset(config, name);
    await this.controller.loadConfig(config);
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
