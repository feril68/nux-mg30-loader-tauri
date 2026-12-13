import { describe, expect, it } from "vitest";
import { analyzePreset, applySafety, describeChanges, detectCharacter } from "$lib/ai/presetSafety";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

function patch(overrides: MG30FullConfig = {}): MG30FullConfig {
  return {
    chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
    reorderMode: "fast",
    ...overrides,
  };
}

const hotAmp: MG30FullConfig = {
  amp: { name: "brit800", parameter: { gain: 78, master: 88, level: 96 } },
  ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 10, lowCut: 20, highCut: 20000 } },
};

describe("tone safety", () => {
  it("detects the character from the request and the patch", () => {
    expect(detectCharacter("shoegaze wall of crackle", patch(), "auto")).toBe("lofi");
    expect(detectCharacter("fuzz doom riff", patch(), "auto")).toBe("driven");
    expect(detectCharacter("clean jazz comping", patch(), "auto")).toBe("clean");
    expect(detectCharacter("", patch({ efx: { name: "muffFuzz", parameter: {} } }), "auto")).toBe(
      "driven",
    );
    // An explicit choice always wins.
    expect(detectCharacter("jazz", hotAmp, "lofi")).toBe("lofi");
  });

  it("leaves a healthy patch untouched", () => {
    const healthy = patch({
      amp: { name: "jazzClean", parameter: { gain: 30, master: 55, level: 60 } },
      ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 0, lowCut: 20, highCut: 20000 } },
      noiseGate: { name: "noiseGate", parameter: { sens: 50, decay: 30 } },
    });

    const { config, report } = applySafety(healthy, { requestText: "clean jazz" });

    expect(report.changes).toEqual([]);
    expect(report.scoreAfter).toBe(100);
    expect(config).toEqual(healthy);
  });

  it("repairs output-stage overload and reports each value", () => {
    const { config, report } = applySafety(hotAmp, {
      requestText: "80s metal",
      character: "driven",
    });

    expect(report.changes.length).toBeGreaterThan(0);
    const ampLevel = config.amp?.parameter?.level ?? 0;
    const irDb = config.ir?.cabinetParameter?.levelIr ?? 0;
    expect(ampLevel).toBeLessThan(96);
    expect(irDb).toBeLessThanOrEqual(10);
    expect(report.scoreAfter).toBeGreaterThan(report.scoreBefore);
    expect(describeChanges(report.changes)).toContain("amp.level");
  });

  it("adds a gate to an un-gated high-gain patch", () => {
    const { config, report } = applySafety(
      patch({ amp: { name: "brit800", parameter: { gain: 78, master: 60, level: 60 } } }),
      { character: "driven" },
    );

    expect(report.issues.some((issue) => issue.code === "gate-missing")).toBe(true);
    expect(config.noiseGate?.name).toBe("noiseGate");
    expect(config.noiseGate?.parameter?.sens).toBe(45);
  });

  it("suppresses runaway delay feedback", () => {
    const { config } = applySafety(
      patch({
        amp: { name: "deluxeRvb", parameter: { gain: 30, master: 50, level: 55 } },
        delay: {
          name: "analogDelay",
          parameter: { rate: 40, echo: 40, inten: 40, subD: 0, feedback: 72 },
        },
      }),
      { character: "clean" },
    );

    expect(config.delay?.parameter?.feedback).toBe(45);
  });

  it("keeps deliberate lo-fi dirt and only warns about overload", () => {
    const lofi = patch({
      ...hotAmp,
      efx: { name: "redFuzz", parameter: {} },
      compressor: { name: "kComp", parameter: { sustain: 80, level: 70, clipping: 60 } },
    });

    const { config, report } = applySafety(lofi, {
      requestText: "lo-fi broken radio",
      character: "auto",
    });

    expect(report.character).toBe("lofi");
    // The amp stack is left exactly as written.
    expect(config.amp?.parameter?.level).toBe(96);
    expect(config.ir?.cabinetParameter?.levelIr).toBe(10);
    expect(
      report.issues.some((issue) => issue.code === "output-stack" && issue.severity === "warn"),
    ).toBe(true);
    // Warnings alone never count as changes.
    expect(report.changes.every((change) => change.block !== "amp")).toBe(true);
  });

  it("still fixes artefacts in a lo-fi patch", () => {
    const lofi = patch({
      amp: { name: "brit800", parameter: { gain: 85, master: 50, level: 60 } },
      delay: { name: "digitalDelay", parameter: { eLevel: 40, feedback: 80, dTime: 30, subD: 0 } },
    });

    const { config } = applySafety(lofi, { requestText: "glitch noise", character: "auto" });

    expect(config.delay?.parameter?.feedback).toBe(45);
    expect(config.noiseGate?.name).toBe("noiseGate");
  });

  it("warns without repairing when the mode is warn", () => {
    const { config, report } = applySafety(hotAmp, { character: "driven", mode: "warn" });

    expect(config).toEqual(hotAmp);
    expect(report.changes).toEqual([]);
    expect(report.issues.every((issue) => issue.severity === "warn")).toBe(true);
  });

  it("changes nothing when the mode is off", () => {
    const { config, report } = applySafety(hotAmp, { character: "driven", mode: "off" });

    expect(config).toBe(hotAmp);
    expect(report.issues).toEqual([]);
    expect(report.scoreBefore).toBe(100);
  });

  it("reports the same issues for read-only analysis", () => {
    const report = analyzePreset(hotAmp, { character: "driven" });

    expect(report.issues.map((issue) => issue.code)).toContain("output-stack");
    expect(report.changes).toEqual([]);
  });

  it("never invents parameters a model does not have", () => {
    const { config } = applySafety(
      patch({ amp: { name: "tweedy", parameter: { gain: 40, tone: 50, master: 60, level: 60 } } }),
      { character: "clean" },
    );

    expect(Object.keys(config.amp?.parameter ?? {})).toEqual(["gain", "tone", "master", "level"]);
  });
});
