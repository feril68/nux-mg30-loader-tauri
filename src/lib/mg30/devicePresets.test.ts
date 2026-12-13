import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeName, encodeName, writeSlot } from "$lib/mg30/core/presetCodec";
import {
  CAPTURED_EDIT_BUFFER,
  CAPTURED_PRESET_NAME,
  CAPTURED_PROGRAM,
  CAPTURED_STORED_SLOT_114,
} from "$lib/mg30/core/capturedPayloads";

const transfer = vi.hoisted(() => ({
  requestPresetReply: vi.fn(),
  sendPresetFrame: vi.fn(),
}));

vi.mock("$lib/mg30/presetTransfer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/mg30/presetTransfer")>();
  return {
    ...actual,
    requestPresetReply: transfer.requestPresetReply,
    sendPresetFrame: transfer.sendPresetFrame,
    frameGapMs: () => 0,
  };
});

import {
  identifyPedalPreset,
  readEditBufferBlockSlots,
  readEditBufferSnapshot,
  savePatchToCurrentPreset,
} from "$lib/mg30/devicePresets";

/** A structurally valid payload with the given name. */
function payloadWithName(name: string): number[] {
  const payload = new Array<number>(213).fill(0);
  for (let slot = 0; slot <= 10; slot += 1) writeSlot(payload, slot, slot + 1);
  for (let slot = 11; slot <= 84; slot += 1) writeSlot(payload, slot, 50);
  for (let slot = 94; slot <= 105; slot += 1) writeSlot(payload, slot, slot - 94);
  encodeName(payload, name);
  return payload;
}

function replyFor(cmd: number, program: number, part: number, payload: number[]): number[] {
  return [0xf0, 0x43, 0x58, 0x70, cmd, 0x02, program, part, ...payload, 0xf7];
}

describe("device presets", () => {
  const CURRENT_PROGRAM = 7;
  const editBuffer = ["LEAD SOLO", "P1", "P2"].map(payloadWithName);
  let written: number[][];

  beforeEach(() => {
    written = [];
    transfer.requestPresetReply.mockReset();
    transfer.sendPresetFrame.mockReset();
    transfer.sendPresetFrame.mockImplementation(async (frame: number[]) => {
      if (frame[4] === 0x0b) written.push(frame.slice(8, frame.length - 1));
    });

    // The pedal reports its open program in the edit-buffer replies, and answers
    // stored reads with whatever was written to that slot.
    transfer.requestPresetReply.mockImplementation(async (request: number[]) => {
      const cmd = request[4];
      const part = request[7];
      if (cmd === 0x0c) {
        return replyFor(0x0c, CURRENT_PROGRAM, part, editBuffer[part]);
      }
      return replyFor(0x0b, CURRENT_PROGRAM, part, written[part] ?? editBuffer[part]);
    });
  });

  it("identifies the preset the pedal has open", async () => {
    const info = await identifyPedalPreset();

    expect(info).toMatchObject({
      program: CURRENT_PROGRAM,
      editBufferName: "LEAD SOLO",
      storedName: "LEAD SOLO",
      identified: true,
    });
  });

  it("reports a slot it cannot match instead of guessing", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) => {
      const cmd = request[4];
      const part = request[7];
      if (cmd === 0x0c) return replyFor(0x0c, CURRENT_PROGRAM, part, editBuffer[part]);
      return replyFor(0x0b, CURRENT_PROGRAM, part, payloadWithName("SOMETHING ELSE"));
    });

    const info = await identifyPedalPreset();

    expect(info.identified).toBe(false);
    expect(info.storedName).toBe("SOMETHING ELSE");
  });

  it("saves the open patch into its own slot and verifies it", async () => {
    const result = await savePatchToCurrentPreset({ name: "New Name" });

    expect(result).toEqual({ program: CURRENT_PROGRAM, name: "New Name", verified: true });

    const sent = transfer.sendPresetFrame.mock.calls.map(([frame]) => frame as number[]);
    expect(sent).toHaveLength(4);

    for (const part of [0, 1, 2]) {
      expect(sent[part].slice(0, 8)).toEqual([
        0xf0,
        0x43,
        0x58,
        0x70,
        0x0b,
        0x01,
        CURRENT_PROGRAM,
        part,
      ]);
      const payload = sent[part].slice(8, sent[part].length - 1);
      if (part === 0) {
        expect(decodeName(payload)).toBe("New Name");
        expect(payload.slice(0, 90)).toEqual(editBuffer[0].slice(0, 90));
      } else {
        expect(payload).toEqual(editBuffer[part]);
      }
    }

    expect(sent[3].slice(0, 8)).toEqual([
      0xf0,
      0x43,
      0x58,
      0x70,
      0x07,
      0x01,
      CURRENT_PROGRAM,
      CURRENT_PROGRAM,
    ]);
  });

  it("refuses to write when the slot cannot be identified", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) => {
      const cmd = request[4];
      const part = request[7];
      if (cmd === 0x0c) return replyFor(0x0c, CURRENT_PROGRAM, part, editBuffer[part]);
      return replyFor(0x0b, CURRENT_PROGRAM, part, payloadWithName("OTHER"));
    });

    await expect(savePatchToCurrentPreset({ name: "New Name" })).rejects.toThrow(
      "Could not identify the preset",
    );
    expect(transfer.sendPresetFrame).not.toHaveBeenCalled();
  });

  it("refuses to flash a payload that does not decode", async () => {
    const garbage = new Array<number>(213).fill(0x7f);
    transfer.requestPresetReply.mockImplementation(async (request: number[]) =>
      replyFor(request[4], CURRENT_PROGRAM, request[7], garbage),
    );

    // Both names decode to garbage, so identification passes but the payload
    // check stops the write.
    await expect(savePatchToCurrentPreset({ name: "New Name" })).rejects.toThrow(
      "does not look valid",
    );
    expect(transfer.sendPresetFrame).not.toHaveBeenCalled();
  });

  it("reports a mismatch when the pedal stores something else", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) => {
      const cmd = request[4];
      const part = request[7];
      if (cmd === 0x0c) return replyFor(0x0c, CURRENT_PROGRAM, part, editBuffer[part]);
      // Stored reads return the original name, so the read-back differs.
      return replyFor(0x0b, CURRENT_PROGRAM, part, editBuffer[part]);
    });

    const result = await savePatchToCurrentPreset({ name: "New Name" });

    expect(result.verified).toBe(false);
  });
  it("identifies the pedal preset from the captured hardware replies", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) => {
      const cmd = request[4];
      const part = request[7];
      if (cmd === 0x0c) return replyFor(0x0c, CAPTURED_PROGRAM, part, CAPTURED_EDIT_BUFFER);
      return replyFor(0x0b, CAPTURED_PROGRAM, part, CAPTURED_STORED_SLOT_114);
    });

    const info = await identifyPedalPreset();

    expect(info).toMatchObject({
      program: CAPTURED_PROGRAM,
      editBufferName: CAPTURED_PRESET_NAME,
      storedName: CAPTURED_PRESET_NAME,
      identified: true,
    });
  });
  it("reads the block slots used for the live CC sync check", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) =>
      replyFor(request[4], CAPTURED_PROGRAM, request[7], CAPTURED_EDIT_BUFFER),
    );

    await expect(readEditBufferBlockSlots()).resolves.toEqual([65, 3, 5, 12, 1, 1, 2, 1, 2, 6, 65]);
  });
  it("reads the pedal's name along with its block slots", async () => {
    transfer.requestPresetReply.mockImplementation(async (request: number[]) =>
      replyFor(request[4], CAPTURED_PROGRAM, request[7], CAPTURED_EDIT_BUFFER),
    );

    await expect(readEditBufferSnapshot()).resolves.toMatchObject({
      name: CAPTURED_PRESET_NAME,
      program: CAPTURED_PROGRAM,
    });
  });
});
