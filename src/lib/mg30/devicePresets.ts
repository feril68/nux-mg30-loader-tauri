import {
  BLOCK_SLOT_COUNT,
  decodeName,
  encodeName,
  readSlot,
  sanitizeDeviceName,
  validatePayload,
} from "./core/presetCodec";
import {
  buildCommitFrame,
  firstBytesHex,
  buildReadFrame,
  buildWriteFrame,
  frameGapMs,
  replyAddress,
  replyPayload,
  requestPresetReply,
  sendPresetFrame,
} from "./presetTransfer";

/** SysEx command numbers from the protocol doc (section 4.2 / 4.4). */
const CMD_STORED_PRESET = 0x0b;
const CMD_EDIT_BUFFER = 0x0c;
const CMD_COMMIT = 0x07;
const OP_DATA = 0x02;

const PART_COUNT = 3;
const WRITE_GAP_MS = 80;
const COMMIT_SETTLE_MS = 300;

/** Program number sent when asking for the edit buffer; the pedal answers with
 * the program it actually has open, which is what identifies the target slot. */
const EDIT_BUFFER_QUERY_PROGRAM = 0;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sameBytes(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

interface PartReply {
  program: number;
  payload: number[];
  frame: number[];
}

async function readPart(cmd: number, program: number, part: number): Promise<PartReply> {
  const frame = await requestPresetReply(buildReadFrame(cmd, program, part), cmd, OP_DATA);
  const address = replyAddress(frame);

  if (address.part !== (part & 0x7f)) {
    throw new Error("The MG-30 answered for a different preset part.");
  }

  return { program: address.program, payload: replyPayload(frame), frame };
}

/**
 * Reads the block-switch slots and the name of the patch the pedal has open.
 * The slots check that live CC still mirrors the pedal; the name tells the user
 * which preset the unit is actually on.
 */
export async function readEditBufferSnapshot(): Promise<{
  slots: number[];
  name: string;
  program: number;
}> {
  const { payload, program } = await readPart(CMD_EDIT_BUFFER, EDIT_BUFFER_QUERY_PROGRAM, 0);
  return {
    slots: Array.from({ length: BLOCK_SLOT_COUNT }, (_, slot) => readSlot(payload, slot)),
    name: decodeName(payload),
    program,
  };
}

/** Block-switch slots only; kept for callers that do not need the name. */
export async function readEditBufferBlockSlots(): Promise<number[]> {
  return (await readEditBufferSnapshot()).slots;
}

/** Name of the preset stored in `program`. */
export async function readStoredPresetName(program: number): Promise<string> {
  return decodeName((await readPart(CMD_STORED_PRESET, program, 0)).payload);
}

export interface PedalPreset {
  /** Program number the pedal reports for the preset it has open. */
  program: number;
  /** Name in the edit buffer — what the app just loaded onto the pedal. */
  editBufferName: string;
  /** Name stored in that slot right now. */
  storedName: string;
  /** True when both names agree, i.e. the slot was identified with confidence. */
  identified: boolean;
  /** Raw reply headers, shown when identification fails. */
  editBufferHeader: string;
  storedHeader: string;
}

/**
 * Works out which preset slot the pedal currently has open. The edit buffer is
 * read through the query program, and the pedal's answer identifies the slot; the
 * names are then compared so a misidentified slot is caught before any write.
 */
export async function identifyPedalPreset(): Promise<PedalPreset & { parts: number[][] }> {
  const parts: number[][] = [];
  let program = EDIT_BUFFER_QUERY_PROGRAM;

  let editBufferFrame: number[] = [];

  for (let part = 0; part < PART_COUNT; part += 1) {
    const reply = await readPart(CMD_EDIT_BUFFER, EDIT_BUFFER_QUERY_PROGRAM, part);
    program = reply.program;
    if (part === 0) editBufferFrame = reply.frame;
    parts.push(reply.payload);
    await wait(frameGapMs());
  }

  const editBufferName = decodeName(parts[0]);
  let storedName = "";
  let storedHeader = "";

  try {
    const stored = await readPart(CMD_STORED_PRESET, program, 0);
    storedName = decodeName(stored.payload);
    storedHeader = firstBytesHex(stored.frame, 10);
  } catch {
    // The slot may be empty; the name comparison below reports that safely.
  }

  return {
    program,
    editBufferName,
    storedName,
    identified: storedName.trim() === editBufferName.trim(),
    editBufferHeader: firstBytesHex(editBufferFrame, 10),
    storedHeader,
    parts,
  };
}

export interface SaveToPedalOptions {
  name: string;
  onProgress?: (message: string) => void;
}

export interface SaveToPedalResult {
  program: number;
  name: string;
  verified: boolean;
}

/**
 * Saves the patch the pedal currently has open into its own preset slot, with a
 * new name. Refuses to write when the slot cannot be identified, because the
 * commit is a flash write to a slot that would otherwise be a guess.
 */
export async function savePatchToCurrentPreset(
  options: SaveToPedalOptions,
): Promise<SaveToPedalResult> {
  const { onProgress } = options;
  const cleanName = sanitizeDeviceName(options.name);

  onProgress?.("Reading the preset the pedal has open…");
  const { program, editBufferName, storedName, identified, editBufferHeader, storedHeader, parts } =
    await identifyPedalPreset();

  if (!identified) {
    throw new Error(
      `Could not identify the preset open on the pedal.\n` +
        `Edit buffer: "${editBufferName || "(empty)"}" (reply ${editBufferHeader})\n` +
        `Preset ${program}: "${storedName || "(empty)"}" (reply ${storedHeader || "none"})\n` +
        `Load the preset on the pedal again and retry; if it repeats, copy the MIDI log.`,
    );
  }

  const issues = validatePayload(parts[0]);
  if (issues.length > 0) {
    const first = issues[0];
    throw new Error(
      `The patch the pedal reported does not look valid (slot ${first.slot}: ${first.reason}). Nothing was written.`,
    );
  }

  onProgress?.(`Writing "${cleanName}" to preset ${program}…`);
  encodeName(parts[0], cleanName);

  for (let part = 0; part < PART_COUNT; part += 1) {
    await sendPresetFrame(buildWriteFrame(CMD_STORED_PRESET, program, part, parts[part]));
    await wait(WRITE_GAP_MS);
  }

  onProgress?.("Committing to the pedal's memory…");
  await sendPresetFrame(buildCommitFrame(CMD_COMMIT, program));
  await wait(COMMIT_SETTLE_MS);

  onProgress?.("Verifying what the pedal stored…");
  const stored: number[][] = [];
  for (let part = 0; part < PART_COUNT; part += 1) {
    stored.push((await readPart(CMD_STORED_PRESET, program, part)).payload);
    await wait(frameGapMs());
  }

  return {
    program,
    name: cleanName,
    verified: stored.every((data, index) => sameBytes(data, parts[index])),
  };
}
