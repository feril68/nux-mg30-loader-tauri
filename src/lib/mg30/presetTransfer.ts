import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { api } from "../api";
import { MIDI_IN_EVENT } from "./midiInput";

const MAX_LOGGED_FRAMES = 40;
const frameLog: string[] = [];

function hex(bytes: number[]): string {
  return bytes.map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

/** Records a frame in a small ring buffer so failures can be diagnosed. */
export function recordFrame(label: "tx" | "rx", bytes: number[]): void {
  frameLog.push(`${label} ${hex(bytes)}`);
  if (frameLog.length > MAX_LOGGED_FRAMES) frameLog.shift();
}

export function formatFrameLog(): string {
  return frameLog.join("\n");
}

export function clearFrameLog(): void {
  frameLog.length = 0;
}

export function firstBytesHex(bytes: number[], count = 12): string {
  return hex(bytes.slice(0, count));
}
const SYSEX_HEADER = [0x43, 0x58, 0x70];
const ZERO6 = [0, 0, 0, 0, 0, 0];

/** Per the protocol doc: allow ~0.6 s for a reply, then give up. */
export const SYSEX_REPLY_TIMEOUT_MS = 900;
const FRAME_GAP_MS = 60;

export function buildReadFrame(cmd: number, program: number, part: number): number[] {
  return [0xf0, ...SYSEX_HEADER, cmd, 0x00, program & 0x7f, part & 0x7f, ...ZERO6, 0xf7];
}

export function buildWriteFrame(
  cmd: number,
  program: number,
  part: number,
  data: number[],
): number[] {
  return [0xf0, ...SYSEX_HEADER, cmd, 0x01, program & 0x7f, part & 0x7f, ...data, 0xf7];
}

export function buildCommitFrame(cmd: number, program: number): number[] {
  return [0xf0, ...SYSEX_HEADER, cmd, 0x01, program & 0x7f, program & 0x7f, ...ZERO6, 0xf7];
}

/** Splits an incoming byte stream into complete SysEx frames. */
export function createFrameAssembler(): { push(bytes: number[]): number[][] } {
  let pending: number[] = [];

  return {
    push(bytes) {
      const frames: number[][] = [];

      for (const byte of bytes) {
        if (byte === 0xf0) {
          pending = [0xf0];
          continue;
        }
        if (pending.length === 0) continue;

        pending.push(byte);
        if (byte === 0xf7) {
          frames.push(pending);
          pending = [];
        }
      }

      return frames;
    },
  };
}

/** True when a frame is a reply for `cmd` with operation `op`. */
export function matchesReply(frame: number[], cmd: number, op: number): boolean {
  return (
    frame.length >= 8 &&
    frame[0] === 0xf0 &&
    frame[1] === SYSEX_HEADER[0] &&
    frame[2] === SYSEX_HEADER[1] &&
    frame[3] === SYSEX_HEADER[2] &&
    frame[4] === cmd &&
    frame[5] === op
  );
}

/** The 7-bit payload of a reply: header, program and part removed. */
export function replyPayload(frame: number[]): number[] {
  return frame.slice(8, frame.length - 1);
}

export function replyAddress(frame: number[]): { program: number; part: number } {
  return { program: frame[6] ?? 0, part: frame[7] ?? 0 };
}

type Waiter = (frame: number[]) => void;

const waiters = new Set<Waiter>();
let unlisten: UnlistenFn | null = null;
let listening: Promise<void> | null = null;

async function ensureListening(): Promise<void> {
  if (listening) return listening;

  listening = (async () => {
    try {
      const assembler = createFrameAssembler();
      unlisten = await listen<number[]>(MIDI_IN_EVENT, (event) => {
        if (!Array.isArray(event.payload)) return;
        for (const frame of assembler.push(event.payload)) {
          for (const waiter of [...waiters]) waiter(frame);
        }
      });
    } catch {
      unlisten = null;
    }
  })();

  return listening;
}

export async function sendPresetFrame(frame: number[]): Promise<void> {
  await api.midi.send(frame);
}

/**
 * Sends a frame and waits for the matching reply. Replies from the pedal arrive
 * on the MIDI input; the timeout is deliberately short, because a missing reply
 * means the device rejected or ignored the request.
 */
export async function requestPresetReply(
  request: number[],
  cmd: number,
  op: number,
  timeoutMs = SYSEX_REPLY_TIMEOUT_MS,
): Promise<number[]> {
  await ensureListening();
  if (!unlisten) throw new Error("The pedal's input is not available.");

  return new Promise<number[]>((resolve, reject) => {
    let settled = false;
    const waiter: Waiter = (frame) => {
      if (settled || !matchesReply(frame, cmd, op)) return;
      settled = true;
      waiters.delete(waiter);
      clearTimeout(timer);
      recordFrame("rx", frame);
      resolve(frame);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      waiters.delete(waiter);
      reject(new Error("The MG-30 did not answer in time."));
    }, timeoutMs);

    waiters.add(waiter);
    recordFrame("tx", request);
    void api.midi.send(request).catch((error: unknown) => {
      if (settled) return;
      settled = true;
      waiters.delete(waiter);
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

export function frameGapMs(): number {
  return FRAME_GAP_MS;
}
