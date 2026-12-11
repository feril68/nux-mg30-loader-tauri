import { describe, expect, it } from "vitest";
import { scaleToMidi } from "./scaler";

describe("scaleToMidi", () => {
  it("maps linear range boundaries to the MIDI parameter boundaries", () => {
    expect(scaleToMidi("levelEq", -15)).toBe(0);
    expect(scaleToMidi("levelEq", 15)).toBe(100);
    expect(scaleToMidi("boost", 0)).toBe(0);
    expect(scaleToMidi("boost", 1)).toBe(100);
  });

  it("clamps linear values outside their configured range", () => {
    expect(scaleToMidi("levelEq", -20)).toBe(0);
    expect(scaleToMidi("levelEq", 20)).toBe(100);
  });

  it("maps logarithmic cutoff endpoints and geometric midpoints", () => {
    expect(scaleToMidi("lowCut", 20)).toBe(0);
    expect(scaleToMidi("lowCut", Math.sqrt(20 * 1000))).toBe(50);
    expect(scaleToMidi("lowCut", 1000)).toBe(100);
    expect(scaleToMidi("highCut", 5000)).toBe(0);
    expect(scaleToMidi("highCut", 10000)).toBe(50);
    expect(scaleToMidi("highCut", 20000)).toBe(100);
  });

  it("clamps logarithmic cutoffs below and above their configured range", () => {
    expect(scaleToMidi("lowCut", 1)).toBe(0);
    expect(scaleToMidi("lowCut", 2000)).toBe(100);
    expect(scaleToMidi("highCut", 1000)).toBe(0);
    expect(scaleToMidi("highCut", 40000)).toBe(100);
  });

  it("uses the default 0-100 range for unknown parameters", () => {
    expect(scaleToMidi("unmappedParameter", 25)).toBe(25);
  });
});
