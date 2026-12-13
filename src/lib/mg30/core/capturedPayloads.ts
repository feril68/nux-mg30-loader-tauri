/**
 * Payloads captured from a real MG-30 (firmware 5.0.2, 2026-12-13) with the
 * frame header and trailing F7 stripped. They are the ground truth for the
 * slot codec: the 7-bit-unit packing, not 8-bit bytes.
 */

const EDIT_BUFFER = `01 02 03 00 0A 0C 00 02 01 00 04 01 00 04 06 01 02 01 00 00 32 00 00 04 00 5A 28 00 64 32 00 06 19 00 6E 46 00 00 00 00 00 08 00 78 4B 00 64 41 00 78 37 00 64 32 00 0E 32 00 64 3A 00 78 35 00 64 32 00 64 32 00 64 32 00 64 02 00 64 32 00 00 00 00 06 23 00 50 06 00 00 00 00 00 04 00 5A 28 00 46 00 00 00 00 00 00 00 00 08 37 00 28 32 00 5A 06 00 02 00 00 64 23 00 42 00 00 06 32 00 64 00 00 04 00 01 48 32 00 00 00 01 70 00 00 00 05 00 02 02 00 06 09 00 08 06 00 0E 08 00 14 0B 01 1A 4B 00 40 53 01 58 61 01 60 20 01 24 6F 01 5E 74 00 00 00 00 00 00 00 10 02 00 08 01 00 20 00 01 48 00 01 48 00 00 00 00 01 20 00 02 5C 0B 02 5C 0B 02 5C 0B`;

const STORED_SLOT_114 = `01 02 01 00 0E 02 01 02 01 01 02 04 00 08 02 01 02 01 00 00 32 00 00 02 00 3E 1D 00 00 00 00 06 3C 01 04 3C 00 00 00 00 00 07 00 3A 4C 01 0E 33 00 76 3A 00 64 4C 00 0E 32 00 64 32 00 64 32 00 64 32 00 64 32 00 64 32 00 64 02 00 42 1F 00 00 00 00 08 32 00 64 14 00 0C 00 00 00 04 00 14 20 00 62 06 00 00 00 00 00 00 00 04 23 00 36 00 00 00 06 00 06 01 00 64 00 01 48 00 00 06 32 00 64 00 00 04 00 01 48 32 00 00 00 01 70 01 00 00 01 00 0A 02 00 10 07 00 06 09 00 08 0A 00 0C 0B 01 1A 4B 00 40 53 01 58 61 01 60 20 01 24 6F 01 5E 74 00 00 00 00 00 00 00 10 02 00 08 01 00 20 00 01 48 00 01 48 00 00 00 00 01 20 00 02 5C 0B 02 5C 0B 02 5C 0B`;

function bytes(hex: string): number[] {
  return hex
    .trim()
    .split(/\s+/)
    .map((byte) => Number.parseInt(byte, 16));
}

export const CAPTURED_EDIT_BUFFER = bytes(EDIT_BUFFER);
export const CAPTURED_STORED_SLOT_114 = bytes(STORED_SLOT_114);

/** Both payloads were reported by the pedal for a preset named "MK Slap Root". */
export const CAPTURED_PRESET_NAME = "MK Slap Root";
/** The program byte the pedal reported for the edit buffer it had open. */
export const CAPTURED_PROGRAM = 0x72;
