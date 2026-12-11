import type { MG30FullConfig } from "../types/mg30";

export const DEFAULT_PRESET_NAME = "starlift-clean";

export const DEFAULT_MG30_CONFIG: MG30FullConfig = {
  reorderMode: "fast",
  chainOrder: [
    "noiseGate",
    "compressor",
    "efx",
    "amp",
    "ir",
    "eq",
    "mod",
    "delay",
    "reverb",
  ],
  wah: {},
  compressor: {
    isSwap: false,
    name: "studioComp",
    parameter: { threshold: 42, ratio: 65, gain: 65, release: 40 },
  },
  efx: { isSwap: false },
  amp: {
    name: "starlift",
    parameter: {
      bass: 50,
      middle: 65,
      mFreq: 65,
      treble: 72,
      contour: 35,
      volume: 75,
      level: 65,
    },
  },
  eq: {
    name: "6BandEq",
    parameter: {
      "100": 0,
      "220": 1,
      "500": 3,
      "1200": 5,
      "2600": 5,
      "6400": 3,
      levelEq: 0,
    },
  },
  noiseGate: {
    name: "noiseGate",
    parameter: { sens: 30, decay: 40 },
  },
  mod: {
    isSwap: false,
    name: "stChorus",
    parameter: { inten: 20, width: 60, rate: 30, subD: 40 },
  },
  delay: {},
  reverb: {
    name: "room",
    parameter: { decay: 12, tone: 55, level: 8 },
  },
  ir: {
    cabinetName: "ampSv410",
    cabinetParameter: { levelIr: 0, lowCut: 50, highCut: 8000 },
    micConfig: {},
  },
};
