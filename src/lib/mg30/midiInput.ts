import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Matches the event name emitted by the Rust MIDI input listener. */
export const MIDI_IN_EVENT = "mg30-midi-in";

export type DeviceMessageHandler = (bytes: number[]) => void;

/**
 * Subscribes to raw MIDI bytes coming from the pedal. Returns null when there is
 * no native bridge (browser dev, unit tests, e2e), so callers can stay silent
 * about the absence of device feedback.
 */
export async function startDeviceListener(
  handler: DeviceMessageHandler,
): Promise<UnlistenFn | null> {
  try {
    return await listen<number[]>(MIDI_IN_EVENT, (event) => {
      if (Array.isArray(event.payload)) handler(event.payload);
    });
  } catch {
    return null;
  }
}
