import { KNOB_SCALE, MODEL_BASE_DICT } from "$lib/mg30/constants";
import { getModelSourceBlock } from "$lib/mg30/swap";
import type {
  EffectBlock,
  MG30BlockConfig,
  MG30FullConfig,
} from "$lib/mg30/types/mg30";

export interface KnobRange {
  min: number;
  max: number;
  step: number;
}

export interface BlockParamEntry extends KnobRange {
  key: string;
  value: number;
}

export interface ActiveBlockParams {
  modelKey: string;
  sourceBlock: EffectBlock;
  params: BlockParamEntry[];
}

export function getBlockModelName(
  block: EffectBlock,
  cfg?: MG30BlockConfig,
): string {
  if (!cfg) return "";
  return block === "ir" ? cfg.cabinetName || "" : cfg.name || "";
}

export function getAvailableModelsForBlock(
  block: EffectBlock,
  cfg?: MG30BlockConfig,
): string[] {
  if (block === "ir") {
    return Object.keys(MODEL_BASE_DICT.ir.irCabinet);
  }
  const sourceBlock = getModelSourceBlock(block, cfg);
  const dict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>;
  return Object.keys(dict || {});
}

export function irCabinetHasMic(cabinetName?: string): boolean {
  if (!cabinetName) return false;
  return Boolean(
    (MODEL_BASE_DICT.ir.irCabinet as Record<string, { hasMic?: boolean }>)[
      cabinetName
    ]?.hasMic,
  );
}

export function parseKnobScale(paramName: string): KnobRange {
  const rawScale = (KNOB_SCALE as Record<string, string>)[paramName] ?? "0-100";
  const match = rawScale.match(/^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/);
  if (!match) return { min: 0, max: 100, step: 1 };
  const min = Number(match[1]);
  const max = Number(match[2]);
  const span = max - min;
  const step = span <= 1 ? 1 : span >= 2000 ? 10 : 1;
  return { min, max, step };
}

export function getDefaultKnobValue(paramKey: string): number {
  if (paramKey === "levelIr") return 0;
  if (paramKey === "lowCut") return 20;
  if (paramKey === "highCut") return 20000;
  const { min, max } = parseKnobScale(paramKey);
  return min < 0 ? 0 : Math.round((min + max) / 2);
}

export function buildDefaultParamsForModel(
  block: EffectBlock,
  modelName: string,
  sourceBlock: EffectBlock,
): Record<string, number> {
  if (!modelName || block === "ir") return {};
  const modelDict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>;
  const keys = (modelDict?.[modelName] ?? []).filter((p) => p !== "unknown");
  const nextParams: Record<string, number> = {};
  for (const key of keys) {
    nextParams[key] = getDefaultKnobValue(key);
  }
  return nextParams;
}

export function getActiveParamsForConfigBlock(
  config: MG30FullConfig | null,
  block: EffectBlock,
): ActiveBlockParams {
  const cfg = config?.[block];
  if (!cfg) return { modelKey: "", sourceBlock: block, params: [] };

  if (block === "ir") {
    const cabKey = cfg.cabinetName || "";
    if (!cabKey) return { modelKey: "", sourceBlock: "ir", params: [] };
    const paramKeys = ["levelIr", "lowCut", "highCut"];
    const currentParams = cfg.cabinetParameter ?? {};
    return {
      modelKey: cabKey,
      sourceBlock: "ir",
      params: paramKeys.map((key) => {
        const range = parseKnobScale(key);
        const value =
          typeof currentParams[key] === "number"
            ? currentParams[key]
            : getDefaultKnobValue(key);
        return { key, value, ...range };
      }),
    };
  }

  const modelKey = cfg.name || "";
  const sourceBlock = getModelSourceBlock(block, cfg);
  if (!modelKey) return { modelKey: "", sourceBlock, params: [] };

  const modelDict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>;
  const paramKeys = (modelDict?.[modelKey] ?? []).filter(
    (p) => p !== "unknown",
  );
  const currentParams = cfg.parameter ?? {};

  return {
    modelKey,
    sourceBlock,
    params: paramKeys.map((key) => {
      const range = parseKnobScale(key);
      const value =
        typeof currentParams[key] === "number"
          ? currentParams[key]
          : getDefaultKnobValue(key);
      return { key, value, ...range };
    }),
  };
}
