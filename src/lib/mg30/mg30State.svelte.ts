import { MG30Controller } from "./MG30Controller";
import { MG30_MESSAGES } from "./constants";
import type { MG30FullConfig } from "./types/mg30";

export type AppState = "initializing" | "ready" | "loading";

const controller = new MG30Controller();

class MG30Store {
  isConnected = $state(false);
  appState = $state<AppState>("initializing");
  status = $state<string>(MG30_MESSAGES.searching);
  isResettingBypass = $state(false);
  private initialized = false;

  async init() {
    if (this.initialized) return;
    this.initialized = true;

    await controller.init(() => {
      this.isConnected = controller.isConnected;
      if (this.isConnected) {
        if (this.appState === "initializing") {
          this.appState = "ready";
        }
        this.status = MG30_MESSAGES.connected;
      } else {
        this.appState = "initializing";
        this.status = MG30_MESSAGES.searching;
      }
    });
  }

  async loadConfig(config: MG30FullConfig) {
    await controller.loadConfig(config);
  }

  async resetAllBypass(): Promise<boolean> {
    if (
      !this.isConnected ||
      this.appState !== "ready" ||
      this.isResettingBypass
    ) {
      return false;
    }
    this.isResettingBypass = true;
    try {
      this.status =
        MG30_MESSAGES.resettingBypass ?? "Resetting all blocks to bypass...";
      await controller.resetAllBlocksToBypass();
      this.status = MG30_MESSAGES.connected;
      return true;
    } catch (err) {
      this.status = `❌ Bypass reset failed: ${err instanceof Error ? err.message : String(err)}`;
      return false;
    } finally {
      this.isResettingBypass = false;
    }
  }
}

export const mg30Store = new MG30Store();
