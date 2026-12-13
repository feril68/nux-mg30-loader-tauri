import { CC_MAPPING_DICT, MODEL_BASE_DICT, SCREEN_FOCUS_CC } from "../constants";
import { scaleFromMidi } from "./scaler";
import type { EffectBlock, MG30FullConfig } from "../types/mg30";

export type IncomingEvent =
  { kind: "cc"; channel: number; cc: number; value: number } | { kind: "sysex"; bytes: number[] };

/**
 * A change the pedal reported about itself. The app applies these to the editor
 * so turning a knob on the unit is reflected on screen.
 */
export type DeviceChange =
  | { kind: "model"; block: EffectBlock; modelName: string; bypassed: boolean }
  | { kind: "focus"; block: EffectBlock }
  | { kind: "param"; block: EffectBlock; param: string; value: number }
  | { kind: "irOption"; param: "irMicType" | "irMicPosition"; value: string };

const MODEL_SELECT_CC_TO_BLOCK = new Map<number, EffectBlock>(
  (Object.entries(CC_MAPPING_DICT.select) as Array<[EffectBlock, number]>).map(([block, cc]) => [
    cc,
    block,
  ]),
);

const KNOB_CC_TO_BLOCK: Array<{ block: EffectBlock; knobIndex: number; cc: number }> = (
  Object.entries(CC_MAPPING_DICT.knob) as Array<[EffectBlock, Record<number, number>]>
).flatMap(([block, knobs]) =>
  Object.entries(knobs).map(([knobIndex, cc]) => ({
    block,
    knobIndex: Number(knobIndex),
    cc,
  })),
);

const IR_OPTION_PARAMS: Record<number, "irMicType" | "irMicPosition"> = {
  1: "irMicType",
  2: "irMicPosition",
};

/** The pedal answers with the same status byte family it receives. */
export function parseIncomingMessage(bytes: number[]): IncomingEvent | null {
  if (bytes.length === 0) return null;

  const [status, ...rest] = bytes;
  if (status === 0xf0) {
    return { kind: "sysex", bytes };
  }

  if ((status & 0xf0) === 0xb0 && rest.length >= 2) {
    return {
      kind: "cc",
      channel: (status & 0x0f) + 1,
      cc: rest[0] & 0x7f,
      value: rest[1] & 0x7f,
    };
  }

  return null;
}

function modelNames(block: EffectBlock): string[] {
  if (block === "ir") return Object.keys(MODEL_BASE_DICT.ir.irCabinet);
  const models = MODEL_BASE_DICT[block] as Record<string, string[]> | undefined;
  return models ? Object.keys(models) : [];
}

/** The constant-time key used by MODEL_BASE_DICT, e.g. "jazz_clean" -> "jazzClean". */
function modelKey(model: string): string {
  return model.replace(/_([a-z])/g, (group) => group[1].toUpperCase());
}

function resolveModelChange(block: EffectBlock, value: number): DeviceChange | null {
  // Bit 6 marks a bypassed block; the low bits are the 1-based model number.
  const modelNumber = value & 0x3f;
  const name = modelNames(block)[modelNumber - 1];
  return name ? { kind: "model", block, modelName: name, bypassed: value >= 0x40 } : null;
}

function resolveKnobChange(
  block: EffectBlock,
  knobIndex: number,
  value: number,
  config: MG30FullConfig,
): DeviceChange | null {
  if (block === "ir") {
    const option = IR_OPTION_PARAMS[knobIndex];
    if (option) {
      const names = Object.keys(
        MODEL_BASE_DICT.ir[option === "irMicType" ? "irMicType" : "irMicPosition"],
      );
      const name = names[value];
      return name ? { kind: "irOption", param: option, value: name } : null;
    }

    const cabinetName = config.ir?.cabinetName;
    if (!cabinetName) return null;
    const cabinet = MODEL_BASE_DICT.ir.irCabinet as Record<
      string,
      { parameter?: string[] } | undefined
    >;
    const param = cabinet[cabinetName]?.parameter?.[knobIndex - 3];
    return param ? { kind: "param", block, param, value: scaleFromMidi(param, value) } : null;
  }

  const model = config[block]?.name;
  if (!model) return null;

  const parameters = (MODEL_BASE_DICT[block] as Record<string, string[]>)[modelKey(model)];
  const param = parameters?.[knobIndex - 1];
  return param ? { kind: "param", block, param, value: scaleFromMidi(param, value) } : null;
}

/**
 * Turns a CC from the pedal into an editor change, using the model currently
 * selected for that block. Returns null for anything the app does not track
 * (screen focus, unassigned CCs, unknown models).
 */
export function resolveDeviceChange(
  cc: number,
  value: number,
  config: MG30FullConfig | null,
): DeviceChange | null {
  if (!config) return null;

  const selectBlock = MODEL_SELECT_CC_TO_BLOCK.get(cc);
  if (selectBlock) {
    return resolveModelChange(selectBlock, value);
  }

  // The pedal reports its screen focus on CC 78, the same CC the app sends to
  // move it; a different block means the user paged the unit itself.
  if (cc === SCREEN_FOCUS_CC) {
    const focused = MODEL_SELECT_CC_TO_BLOCK.get(value);
    return focused ? { kind: "focus", block: focused } : null;
  }

  const knob = KNOB_CC_TO_BLOCK.find((entry) => entry.cc === cc);
  if (!knob) return null;

  return resolveKnobChange(knob.block, knob.knobIndex, value, config);
}
