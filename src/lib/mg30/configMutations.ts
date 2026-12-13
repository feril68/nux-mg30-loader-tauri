import { buildDefaultParamsForModel, irCabinetHasMic } from "$lib/mg30/blockHelpers";
import { getSwapTargetBlock, isSwappableBlock, SWAPPABLE_BLOCKS } from "$lib/mg30/swap";
import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

export const DEFAULT_MG30_CHAIN: EffectBlock[] = [
  "noiseGate",
  "compressor",
  "efx",
  "amp",
  "ir",
  "eq",
  "mod",
  "delay",
  "reverb",
];

export function hasNonDefaultChainOrder(
  chainOrder?: EffectBlock[],
  defaultChain: EffectBlock[] = DEFAULT_MG30_CHAIN,
): boolean {
  if (!chainOrder || chainOrder.length === 0) return false;
  if (chainOrder.length !== defaultChain.length) return true;
  return chainOrder.some((block, idx) => block !== defaultChain[idx]);
}

export function resolveReorderMode(
  config: Pick<MG30FullConfig, "chainOrder" | "compressor" | "efx" | "mod">,
  defaultChain: EffectBlock[] = DEFAULT_MG30_CHAIN,
): "fast" | "stable" {
  const anySwapEnabled = SWAPPABLE_BLOCKS.some((block) => Boolean(config[block]?.isSwap));
  return anySwapEnabled || hasNonDefaultChainOrder(config.chainOrder, defaultChain)
    ? "stable"
    : "fast";
}

export function mutateMG30Config(
  currentConfig: MG30FullConfig,
  mutator: (draft: MG30FullConfig) => void,
  defaultChain: EffectBlock[] = DEFAULT_MG30_CHAIN,
): MG30FullConfig {
  const draft = structuredClone(currentConfig);
  mutator(draft);
  draft.reorderMode = resolveReorderMode(draft, defaultChain);
  return draft;
}

/**
 * Bypassing keeps the model and its parameters: the pedal encodes bypass as the
 * same block-switch CC with bit 6 set, so the model must stay known.
 */
export function applyBypassToggleToConfig(
  currentConfig: MG30FullConfig,
  block: EffectBlock,
  nextBypass: boolean,
): MG30FullConfig | null {
  return mutateMG30Config(currentConfig, (draft) => {
    draft[block] = {
      ...(draft[block] ?? {}),
      bypass: nextBypass,
    };
  });
}

export function applySwapToggleToConfig(
  currentConfig: MG30FullConfig,
  block: EffectBlock,
  nextSwap: boolean,
  defaultChain: EffectBlock[] = DEFAULT_MG30_CHAIN,
): MG30FullConfig | null {
  if (!isSwappableBlock(block)) return null;
  const targetBlock = getSwapTargetBlock(block);

  return mutateMG30Config(
    currentConfig,
    (draft) => {
      draft[block] = {
        ...(draft[block] ?? {}),
        isSwap: nextSwap,
      };
      if (nextSwap && targetBlock) {
        if (isSwappableBlock(targetBlock)) {
          draft[targetBlock] = {
            ...(draft[targetBlock] ?? {}),
            isSwap: false,
          };
        }
      }
    },
    defaultChain,
  );
}

export function applyChainReorderToConfig(
  currentConfig: MG30FullConfig,
  sourceBlock: EffectBlock,
  targetBlock: EffectBlock,
  defaultChain: EffectBlock[] = DEFAULT_MG30_CHAIN,
): MG30FullConfig | null {
  if (sourceBlock === targetBlock) return null;

  let reordered = false;
  const next = mutateMG30Config(
    currentConfig,
    (draft) => {
      const currentOrder = draft.chainOrder?.length ? [...draft.chainOrder] : [...defaultChain];
      const fromIndex = currentOrder.indexOf(sourceBlock);
      const toIndex = currentOrder.indexOf(targetBlock);
      if (fromIndex === -1 || toIndex === -1) return;

      currentOrder.splice(fromIndex, 1);
      currentOrder.splice(toIndex, 0, sourceBlock);
      draft.chainOrder = currentOrder;
      reordered = true;
    },
    defaultChain,
  );

  return reordered ? next : null;
}

export function applyBlockModelChangeToConfig(
  currentConfig: MG30FullConfig,
  block: EffectBlock,
  newModel: string,
  sourceBlock: EffectBlock,
): MG30FullConfig {
  return mutateMG30Config(currentConfig, (draft) => {
    const currentBlockCfg = draft[block];

    if (block === "ir") {
      const hasMic = irCabinetHasMic(newModel);
      const nextMicType = currentBlockCfg?.micConfig?.irMicType || "s57";
      const nextMicPos = currentBlockCfg?.micConfig?.irMicPosition || "center";

      if (!newModel) {
        draft.ir = {};
        return;
      }
      // Rebuilt from scratch, so a stale `bypass` flag is dropped: choosing a
      // model turns the block back on, OFF is the bypass toggle.
      draft.ir = {
        cabinetName: newModel,
        cabinetParameter: draft.ir?.cabinetParameter ?? {
          levelIr: 0,
          lowCut: 50,
          highCut: 8000,
        },
        micConfig: hasMic ? { irMicType: nextMicType, irMicPosition: nextMicPos } : {},
      };
      return;
    }

    const existing = currentBlockCfg ?? {};
    const swappable = isSwappableBlock(block);
    if (!newModel) {
      draft[block] = swappable ? { isSwap: Boolean(existing.isSwap) } : {};
      return;
    }

    draft[block] = {
      ...(swappable ? { isSwap: Boolean(existing.isSwap) } : {}),
      name: newModel,
      parameter: buildDefaultParamsForModel(block, newModel, sourceBlock),
    };
  });
}

export function applyIrMicChangeToConfig(
  currentConfig: MG30FullConfig,
  field: "irMicType" | "irMicPosition",
  value: string,
): MG30FullConfig | null {
  const cabModel = currentConfig.ir?.cabinetName || "";
  if (!cabModel || !irCabinetHasMic(cabModel)) return null;

  return mutateMG30Config(currentConfig, (draft) => {
    draft.ir = draft.ir ?? { cabinetName: cabModel };
    draft.ir.micConfig = {
      irMicType: draft.ir.micConfig?.irMicType || "s57",
      irMicPosition: draft.ir.micConfig?.irMicPosition || "center",
      [field]: value,
    };
  });
}

export function applyBlockParamChangeToConfig(
  currentConfig: MG30FullConfig,
  block: EffectBlock,
  paramKey: string,
  rawValue: number,
): MG30FullConfig | null {
  const currentBlockCfg = currentConfig[block];
  if (!currentBlockCfg) return null;

  if (block === "ir") {
    const cabModel = currentBlockCfg.cabinetName || "";
    if (!cabModel) return null;
    return mutateMG30Config(currentConfig, (draft) => {
      draft.ir = draft.ir ?? { cabinetName: cabModel };
      draft.ir.cabinetParameter = {
        ...(draft.ir.cabinetParameter ?? {}),
        [paramKey]: rawValue,
      };
    });
  }

  const modelName = currentBlockCfg.name || "";
  if (!modelName) return null;

  return mutateMG30Config(currentConfig, (draft) => {
    draft[block] = draft[block] ?? { name: modelName };
    draft[block]!.parameter = {
      ...(draft[block]!.parameter ?? {}),
      [paramKey]: rawValue,
    };
  });
}
