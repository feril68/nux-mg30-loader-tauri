/**
 * Preset payload codec (see the MG-30 protocol doc, sections 5 and 7.1, and the
 * captured hardware payloads in `capturedPayloads.ts`).
 *
 * The payload is the 213 bytes of a reply between the header and the trailing F7.
 * Those bytes are **7-bit units** (all values 0x00-0x7F), and a slot's seven bits
 * are packed MSB-first across consecutive units. Slots are two per 21-bit group,
 * and the preset name lives in slots 106-121.
 */

export const PRESET_NAME_MAX = 16;
export const NAME_FIRST_SLOT = 106;
const UNIT_BITS = 7;

/** First bit of slot `k` inside the payload. */
export function slotBit(k: number): number {
  return 6 + 21 * (k >> 1) + 8 * (k & 1);
}

export function readSlot(payload: number[], k: number): number {
  const bit = slotBit(k);
  let value = 0;

  for (let i = 0; i < UNIT_BITS; i += 1) {
    const position = bit + i;
    const unit = payload[Math.floor(position / UNIT_BITS)] ?? 0;
    const shift = UNIT_BITS - 1 - (position % UNIT_BITS);
    value = (value << 1) | ((unit >> shift) & 1);
  }

  return value;
}

export function writeSlot(payload: number[], k: number, value: number): void {
  const bit = slotBit(k);

  for (let i = 0; i < UNIT_BITS; i += 1) {
    const position = bit + i;
    const index = Math.floor(position / UNIT_BITS);
    const mask = 1 << (UNIT_BITS - 1 - (position % UNIT_BITS));
    const bitValue = (value >> (UNIT_BITS - 1 - i)) & 1;
    payload[index] = ((payload[index] ?? 0) & ~mask) | (bitValue ? mask : 0);
  }
}

export function decodeName(payload: number[]): string {
  const characters = Array.from({ length: PRESET_NAME_MAX }, (_, i) =>
    readSlot(payload, NAME_FIRST_SLOT + i),
  );

  return String.fromCharCode(...characters)
    .replace(/\0.*$/, "")
    .trimEnd();
}

/** Device names are 16 printable ASCII characters, zero padded. */
export function sanitizeDeviceName(name: string): string {
  // Trim before truncating so a stray space does not eat a character's room.
  return Array.from(name)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code <= 0x7e;
    })
    .join("")
    .trim()
    .slice(0, PRESET_NAME_MAX)
    .trimEnd();
}

export function encodeName(payload: number[], name: string): void {
  const clean = sanitizeDeviceName(name);

  for (let i = 0; i < PRESET_NAME_MAX; i += 1) {
    writeSlot(payload, NAME_FIRST_SLOT + i, i < clean.length ? clean.charCodeAt(i) : 0);
  }
}

/** The 11 block slots: model number, plus 0x40 when the block is bypassed. */
export const BLOCK_SLOT_COUNT = 11;

export interface PayloadIssue {
  slot: number;
  value: number;
  reason: string;
}

/**
 * Sanity-checks a freshly read payload before it is ever written back. A wrong
 * bit layout shows up here as nonsense in the block or name slots, which is what
 * keeps an unverified codec from flashing garbage into a preset slot.
 */
export function validatePayload(payload: number[]): PayloadIssue[] {
  const issues: PayloadIssue[] = [];

  if (payload.length < 180) {
    issues.push({ slot: -1, value: payload.length, reason: "payload is too short" });
    return issues;
  }

  for (let slot = 0; slot < BLOCK_SLOT_COUNT; slot += 1) {
    const model = readSlot(payload, slot) & 0x3f;
    if (model === 0) {
      issues.push({ slot, value: readSlot(payload, slot), reason: "block switch has no model" });
    }
  }

  for (let slot = NAME_FIRST_SLOT; slot < NAME_FIRST_SLOT + PRESET_NAME_MAX; slot += 1) {
    const value = readSlot(payload, slot);
    if (value !== 0 && (value < 0x20 || value > 0x7e)) {
      issues.push({ slot, value, reason: "name slot is not printable ASCII" });
    }
  }

  return issues;
}
