import { describe, expect, it } from "vitest";
import {
  PRESET_NAME_MAX,
  decodeName,
  encodeName,
  readSlot,
  sanitizeDeviceName,
  slotBit,
  validatePayload,
  writeSlot,
} from "$lib/mg30/core/presetCodec";
import {
  CAPTURED_EDIT_BUFFER,
  CAPTURED_PRESET_NAME,
  CAPTURED_STORED_SLOT_114,
} from "$lib/mg30/core/capturedPayloads";

/** A structurally valid payload: nine models, knobs at 50, a chain order. */
function createPayload(): number[] {
  const payload = new Array<number>(213).fill(0);

  for (let slot = 0; slot <= 10; slot += 1) {
    writeSlot(payload, slot, slot + 1);
  }
  for (let slot = 11; slot <= 84; slot += 1) {
    writeSlot(payload, slot, 50);
  }
  for (let slot = 94; slot <= 105; slot += 1) {
    writeSlot(payload, slot, slot - 94);
  }

  return payload;
}

describe("preset payload codec", () => {
  it("places the slots on the documented bit offsets", () => {
    expect(slotBit(0)).toBe(6);
    expect(slotBit(1)).toBe(14);
    expect(slotBit(2)).toBe(27);
    expect(slotBit(106)).toBe(6 + 21 * 53);
  });

  it("round-trips a slot value", () => {
    const payload = createPayload();

    writeSlot(payload, 60, 123);

    expect(readSlot(payload, 60)).toBe(123);
  });

  it("encodes and decodes a name", () => {
    const payload = createPayload();

    encodeName(payload, "Lead Solo");

    expect(decodeName(payload)).toBe("Lead Solo");
  });

  it("zero-pads a short name and terminates at the first NUL", () => {
    const payload = createPayload();

    encodeName(payload, "AB");

    expect(decodeName(payload)).toBe("AB");
    expect(readSlot(payload, 108)).toBe(0);
    expect(readSlot(payload, 106 + PRESET_NAME_MAX - 1)).toBe(0);
  });

  it("clamps to 16 printable ASCII characters", () => {
    const payload = createPayload();

    encodeName(payload, "  Ünïcode Preset Name That Is Far Too Long  ");

    const name = decodeName(payload);
    expect(name.length).toBeLessThanOrEqual(PRESET_NAME_MAX);
    expect(name).toBe("ncode Preset Nam");
    expect(sanitizeDeviceName("Café")).toBe("Caf");
  });

  it("never touches the block or knob slots when renaming", () => {
    const payload = createPayload();
    const before = Array.from({ length: 106 }, (_, slot) => readSlot(payload, slot));

    encodeName(payload, "Renamed");

    const after = Array.from({ length: 106 }, (_, slot) => readSlot(payload, slot));
    expect(after).toEqual(before);
  });

  it("accepts a well-formed payload", () => {
    expect(validatePayload(createPayload())).toEqual([]);
  });

  it("reports a payload whose layout does not decode", () => {
    const payload = createPayload();
    // Overwrite the name area with values a wrong bit layout would produce.
    for (let slot = 106; slot < 106 + PRESET_NAME_MAX; slot += 1) {
      writeSlot(payload, slot, 0x7f);
    }

    const issues = validatePayload(payload);
    expect(issues.some((issue) => issue.reason.includes("printable ASCII"))).toBe(true);
  });

  it("reports a payload that is too short to hold the slots", () => {
    expect(validatePayload(new Array(40).fill(0))).toEqual([
      { slot: -1, value: 40, reason: "payload is too short" },
    ]);
  });
  it("decodes a payload captured from the pedal", () => {
    // Regression guard for the packing: 7-bit units, not 8-bit bytes.
    expect(decodeName(CAPTURED_EDIT_BUFFER)).toBe(CAPTURED_PRESET_NAME);
    expect(decodeName(CAPTURED_STORED_SLOT_114)).toBe(CAPTURED_PRESET_NAME);

    // Slots 94-103 hold the chain: a permutation of the ten block positions.
    const chain = Array.from({ length: 10 }, (_, index) =>
      readSlot(CAPTURED_EDIT_BUFFER, 94 + index),
    );
    expect([...chain].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

    const blocks = Array.from({ length: 11 }, (_, slot) => readSlot(CAPTURED_EDIT_BUFFER, slot));
    for (const value of blocks) {
      expect(value & 0x3f).toBeGreaterThanOrEqual(1);
      expect(value & 0x3f).toBeLessThanOrEqual(63);
    }
  });

  it("accepts the captured payloads", () => {
    expect(validatePayload(CAPTURED_EDIT_BUFFER)).toEqual([]);
    expect(validatePayload(CAPTURED_STORED_SLOT_114)).toEqual([]);
  });

  it("renames the captured payload without disturbing its other slots", () => {
    const payload = [...CAPTURED_EDIT_BUFFER];
    const before = Array.from({ length: 106 }, (_, slot) => readSlot(payload, slot));

    encodeName(payload, "Renamed");

    expect(decodeName(payload)).toBe("Renamed");
    expect(Array.from({ length: 106 }, (_, slot) => readSlot(payload, slot))).toEqual(before);
  });
});
