import { describe, expect, it } from "vitest";
import { CC_MAPPING_DICT, MODEL_BASE_DICT } from "$lib/mg30/constants";
import { parseIncomingMessage, resolveDeviceChange } from "$lib/mg30/core/incomingCc";
import { scaleFromMidi, scaleToMidi } from "$lib/mg30/core/scaler";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

const config: MG30FullConfig = {
  chainOrder: ["noiseGate", "amp"],
  amp: { name: "starlift", parameter: { bass: 40 } },
  noiseGate: { name: "noiseGate" },
};

describe("incoming MIDI from the pedal", () => {
  it("parses control changes and system exclusive", () => {
    expect(parseIncomingMessage([0xb0, 78, 5])).toEqual({
      kind: "cc",
      channel: 1,
      cc: 78,
      value: 5,
    });
    expect(parseIncomingMessage([0xf0, 0x43, 0x58, 0x70, 0xf7])).toEqual({
      kind: "sysex",
      bytes: [0xf0, 0x43, 0x58, 0x70, 0xf7],
    });
    expect(parseIncomingMessage([0x90, 60, 100])).toBeNull();
    expect(parseIncomingMessage([])).toBeNull();
  });

  it("maps a block switch CC back to the model name", () => {
    const firstModel = Object.keys(MODEL_BASE_DICT.amp)[0];
    const ampCc = CC_MAPPING_DICT.select.amp;

    expect(resolveDeviceChange(ampCc, 1, config)).toEqual({
      kind: "model",
      block: "amp",
      modelName: firstModel,
      bypassed: false,
    });
    // Bit 6 marks a bypassed block.
    expect(resolveDeviceChange(ampCc, 1 | 0x40, config)).toEqual({
      kind: "model",
      block: "amp",
      modelName: firstModel,
      bypassed: true,
    });
    expect(resolveDeviceChange(ampCc, 0, config)).toBeNull();
  });

  it("maps a knob CC to the currently selected model's parameter", () => {
    const expectedParam = (MODEL_BASE_DICT.amp as Record<string, string[]>).starlift[0];
    const bassCc = (CC_MAPPING_DICT.knob.amp as Record<number, number>)[1];

    expect(resolveDeviceChange(bassCc, 77, config)).toEqual({
      kind: "param",
      block: "amp",
      param: expectedParam,
      value: 77,
    });
  });

  it("keeps IR mic selectors as names", () => {
    const irConfig: MG30FullConfig = {
      ir: { cabinetName: "jz120", micConfig: { irMicType: "u87" } },
    };
    const micTypeName = Object.keys(MODEL_BASE_DICT.ir.irMicType)[1];
    const micTypeCc = (CC_MAPPING_DICT.knob.ir as Record<number, number>)[1];

    expect(resolveDeviceChange(micTypeCc, 1, irConfig)).toEqual({
      kind: "irOption",
      param: "irMicType",
      value: micTypeName,
    });
  });

  it("reports the screen the pedal moved to", () => {
    expect(resolveDeviceChange(78, CC_MAPPING_DICT.select.noiseGate, config)).toEqual({
      kind: "focus",
      block: "noiseGate",
    });
    // A focus value that is not a block is ignored.
    expect(resolveDeviceChange(78, 99, config)).toBeNull();
  });

  it("ignores CCs it does not track", () => {
    // The device emits CC 79 in bursts; it carries no editor state.
    expect(resolveDeviceChange(79, 92, config)).toBeNull();
    expect(resolveDeviceChange(120, 1, config)).toBeNull();
  });

  it("needs the model to resolve a knob", () => {
    expect(resolveDeviceChange(11, 40, {})).toBeNull();
    expect(resolveDeviceChange(11, 40, null)).toBeNull();
  });

  it("round-trips a knob value through the scaler", () => {
    for (const value of [0, 25, 50, 100]) {
      expect(scaleFromMidi("bass", scaleToMidi("bass", value))).toBe(value);
    }

    // Log-scaled cut knobs keep the knob position, not the exact value, because
    // the forward mapping truncates.
    for (const midi of [10, 50, 90]) {
      const roundTripped = scaleToMidi("lowCut", scaleFromMidi("lowCut", midi));
      expect(Math.abs(roundTripped - midi)).toBeLessThanOrEqual(1);
    }
  });
});
