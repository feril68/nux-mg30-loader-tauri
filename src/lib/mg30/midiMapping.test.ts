import { describe, expect, it } from "vitest";
import { resolveModelSelection, resolveParameterChange } from "$lib/mg30/midiMapping";

describe("MIDI model and parameter mapping", () => {
  it("maps known models to their block select CC and one-based index", () => {
    expect(resolveModelSelection("compressor", "studioComp", "compressor")).toEqual({
      cc: 1,
      value: 3,
    });
    expect(resolveModelSelection("compressor", "unknown", "compressor")).toBeNull();
  });

  it("applies the configured offset when selecting a swapped model source", () => {
    expect(resolveModelSelection("efx", "stChorus", "mod")).toEqual({
      cc: 2,
      value: 23,
    });
  });

  it("maps numeric compressor parameters through model parameter order", () => {
    expect(
      resolveParameterChange("compressor", "studioComp", "threshold", 50, "compressor"),
    ).toEqual({ cc: 14, value: 50, knobIndex: 1 });
    expect(
      resolveParameterChange("compressor", "studioComp", "notAParameter", 50, "compressor"),
    ).toBeNull();
  });

  it("maps IR controls and string-valued mic options", () => {
    expect(resolveParameterChange("ir", "jz120", "irMicType", "u87", "ir")).toEqual({
      cc: 66,
      value: 2,
      knobIndex: 1,
    });
    expect(resolveParameterChange("ir", "jz120", "lowCut", 50, "ir")).toMatchObject({
      cc: 69,
      knobIndex: 4,
    });
    expect(resolveParameterChange("amp", "starlift", "bass", 50, "ir")).toBeNull();
  });
  it("sets bit 6 when the block is bypassed", () => {
    const on = resolveModelSelection("amp", "starlift", "amp");
    const bypassed = resolveModelSelection("amp", "starlift", "amp", true);

    expect(on).not.toBeNull();
    expect(bypassed).not.toBeNull();
    expect(bypassed!.cc).toBe(on!.cc);
    expect(bypassed!.value).toBe(on!.value + 0x40);
  });
});
