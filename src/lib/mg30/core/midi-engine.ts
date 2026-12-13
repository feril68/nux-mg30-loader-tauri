// src/lib/mg30/core/midi-engine.ts (Clean Rust-only version)
import { api } from "../../api";
import { withTimeout } from "$lib/utils/withTimeout";
import { recordOutboundCc } from "./echoGuard";

/**
 * A stalled bridge must not leave a load spinning forever. The write deadline is
 * generous enough for a full patch; the port query only needs to be quick so the
 * connection badge settles.
 */
export const MIDI_WRITE_TIMEOUT_MS = 15_000;
export const MIDI_PORT_QUERY_TIMEOUT_MS = 8_000;

const WRITE_TIMEOUT_MESSAGE =
  "No response from the MG-30 while sending MIDI data. The pedal may hold a partially written patch — load a preset again to be sure.";
const PORT_QUERY_TIMEOUT_MESSAGE = "The MIDI system did not answer while looking for the MG-30.";

export class MG30Engine {
  private nativeConnected = false;
  private selectedOutput: string | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  /** When the app last wrote to the pedal, so checks can wait for quiet. */
  lastSendAt = 0;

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
      const ports = await withTimeout(
        api.midi.list(),
        MIDI_PORT_QUERY_TIMEOUT_MS,
        PORT_QUERY_TIMEOUT_MESSAGE,
      );
      const stillPresent = ports.outputs.some((name) => name.toLowerCase().includes("mg-30"));

      if (!stillPresent) {
        if (this.nativeConnected) {
          this.nativeConnected = false;
          this.selectedOutput = null;
          onStateChange();
        }
        return;
      }

      if (!this.nativeConnected) {
        const res = await withTimeout(
          api.midi.connect("MG-30"),
          MIDI_PORT_QUERY_TIMEOUT_MS,
          PORT_QUERY_TIMEOUT_MESSAGE,
        );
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
      // Live knob traffic is best-effort: a lost message only means one step was
      // skipped, and a dropped pedal is noticed by the connection poll instead.
      recordOutboundCc(cc, clampedValue);
      this.lastSendAt = Date.now();
      void api.midi.send([0xb0, cc, clampedValue]).catch(() => undefined);
    }
  }

  async sendSysEx(data: number[]): Promise<void> {
    if (this.nativeConnected) {
      this.lastSendAt = Date.now();
      await withTimeout(api.midi.send(data), MIDI_WRITE_TIMEOUT_MS, WRITE_TIMEOUT_MESSAGE);
    }
  }

  destroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
  }
}
