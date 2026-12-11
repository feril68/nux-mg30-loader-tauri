// src/lib/mg30/core/midi-engine.ts (Clean Rust-only version)
import { api } from "../../api";

export class MG30Engine {
  private nativeConnected = false;
  private selectedOutput: string | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  get isConnected(): boolean {
    return this.nativeConnected;
  }

  async setup(onStateChange: () => void): Promise<void> {
    await this.tryNativeConnect(onStateChange);
    this.pollTimer = setInterval(() => {
      void this.tryNativeConnect(onStateChange);
    }, 2000);
  }

  private async tryNativeConnect(onStateChange: () => void): Promise<void> {
    try {
      // Check if MG-30 is still present in OS MIDI outputs
      const ports = await api.midi.list();
      const stillPresent = ports.outputs.some((name) =>
        name.toLowerCase().includes("mg-30"),
      );

      if (!stillPresent) {
        if (this.nativeConnected) {
          this.nativeConnected = false;
          this.selectedOutput = null;
          onStateChange();
        }
        return;
      }

      if (!this.nativeConnected) {
        const res = await api.midi.connect("MG-30");
        if (res.connected) {
          this.nativeConnected = true;
          this.selectedOutput = res.selectedOutput;
          onStateChange();
        }
      }
    } catch {
      if (this.nativeConnected) {
        this.nativeConnected = false;
        this.selectedOutput = null;
        onStateChange();
      }
    }
  }

  sendCC(cc: number, value: number): void {
    const clampedValue = Math.max(0, Math.min(127, Math.round(value)));
    if (this.nativeConnected) {
      void api.midi.send([0xb0, cc, clampedValue]);
    }
  }

  async sendSysEx(data: number[]): Promise<void> {
    if (this.nativeConnected) {
      await api.midi.send(data);
    }
  }

  destroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
  }
}
