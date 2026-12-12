import { DEFAULT_MG30_CHAIN } from "$lib/mg30/configMutations";
import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

export interface ParamChange {
  block: EffectBlock;
  param: string;
  value: number;
}

const PARAM_BLOCKS: EffectBlock[] = ["wah", ...DEFAULT_MG30_CHAIN];

function withoutParameters(config: MG30FullConfig): string {
  const copy = { ...config };
  for (const block of PARAM_BLOCKS) {
    const blockConfig = copy[block];
    if (!blockConfig) continue;
    const normalized = { ...blockConfig };
    if (block === "ir") {
      delete normalized.cabinetParameter;
    } else {
      delete normalized.parameter;
    }
    copy[block] = normalized;
  }
  return JSON.stringify(copy);
}

/**
 * Detects "exactly one knob moved" between two configs, which lets undo/redo
 * send a single CC instead of a full device reload.
 */
export function findSingleParamChange(
  previous: MG30FullConfig,
  next: MG30FullConfig,
): ParamChange | null {
  if (withoutParameters(previous) !== withoutParameters(next)) return null;

  const changes: ParamChange[] = [];
  for (const block of PARAM_BLOCKS) {
    const previousBlock = previous[block];
    const nextBlock = next[block];
    const previousParams =
      block === "ir" ? previousBlock?.cabinetParameter : previousBlock?.parameter;
    const nextParams = block === "ir" ? nextBlock?.cabinetParameter : nextBlock?.parameter;

    const keys = new Set([...Object.keys(previousParams ?? {}), ...Object.keys(nextParams ?? {})]);

    for (const param of keys) {
      const previousValue = previousParams?.[param];
      const value = nextParams?.[param];
      if (previousValue === value) continue;
      if (typeof value !== "number") return null;
      changes.push({ block, param, value });
    }
  }

  return changes.length === 1 ? changes[0] : null;
}
