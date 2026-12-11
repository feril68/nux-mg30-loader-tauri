import type { EffectBlock } from "../types/mg30";

export const BLOCK_LABELS: Record<EffectBlock, string> = {
  noiseGate: "GATE",
  compressor: "COMP",
  efx: "EFX",
  amp: "AMP",
  ir: "IR CAB",
  eq: "EQ",
  mod: "MOD",
  delay: "DLY",
  reverb: "RVB",
  wah: "WAH",
};
