import { scaleToMidi } from "./core/scaler";
import { CC_MAPPING_DICT, MODEL_BASE_DICT } from "./constants";
import type { EffectBlock } from "./types/mg30";
import { isSwappableBlock, type SwappableBlock } from "./swap";

type SwapRoute = `${SwappableBlock}->${EffectBlock}`;
type IrCabinetConfig = { parameter?: string[] };
type StandardModelSourceBlock = Exclude<EffectBlock, "ir">;
type MidiCommand = { cc: number; value: number };
type ParameterCommand = MidiCommand & { knobIndex: number };

const swapModelSelectOffsetByRoute: Partial<Record<SwapRoute, number>> = {
  "compressor->efx": 3,
  "efx->mod": 20,
  "mod->efx": 15,
};

function getModelList(modelSourceBlock: EffectBlock): string[] {
  if (modelSourceBlock === "ir") {
    return Object.keys(MODEL_BASE_DICT.ir.irCabinet);
  }

  return Object.keys(MODEL_BASE_DICT[modelSourceBlock]);
}

function resolveModelSelectValue(
  block: EffectBlock,
  modelSourceBlock: EffectBlock,
  modelIndex: number,
): number {
  const baseSelectValue = modelIndex + 1;

  if (!isSwappableBlock(block) || block === modelSourceBlock) {
    return baseSelectValue;
  }

  const route = `${block}->${modelSourceBlock}` as SwapRoute;
  const routeOffset = swapModelSelectOffsetByRoute[route];
  if (routeOffset === undefined) {
    return baseSelectValue;
  }

  return baseSelectValue + routeOffset;
}

export function resolveModelSelection(
  block: EffectBlock,
  modelName: string,
  modelSourceBlock: EffectBlock,
): MidiCommand | null {
  if (!MODEL_BASE_DICT[modelSourceBlock]) return null;

  const modelIndex = getModelList(modelSourceBlock).indexOf(modelName);
  const cc = CC_MAPPING_DICT.select[block];
  if (cc === undefined || modelIndex === -1) return null;

  return {
    cc,
    value: resolveModelSelectValue(block, modelSourceBlock, modelIndex),
  };
}

function resolveIrOptionValue(param: string, rawValue: string): number {
  if (param === "irMicType") {
    const index = Object.keys(MODEL_BASE_DICT.ir.irMicType).indexOf(rawValue);
    return index >= 0 ? index : 0;
  }

  if (param === "irMicPosition") {
    const index = Object.keys(MODEL_BASE_DICT.ir.irMicPosition).indexOf(
      rawValue,
    );
    return index >= 0 ? index : 0;
  }

  return 0;
}

function resolveKnobIndex(
  block: EffectBlock,
  modelSourceBlock: EffectBlock,
  model: string,
  param: string,
): number {
  if (block === "ir") {
    if (param === "irMicType") return 1;
    if (param === "irMicPosition") return 2;

    const cabinet = (
      MODEL_BASE_DICT.ir.irCabinet as Record<
        string,
        IrCabinetConfig | undefined
      >
    )[model];
    const parameterIndex = cabinet?.parameter?.indexOf(param) ?? -1;
    return parameterIndex === -1 ? -1 : parameterIndex + 3;
  }

  if (modelSourceBlock === "ir") return -1;

  const parameters = (
    MODEL_BASE_DICT[modelSourceBlock] as Record<string, string[]>
  )[model];
  if (!parameters) return -1;

  const parameterIndex = parameters.indexOf(param);
  return parameterIndex === -1 ? -1 : parameterIndex + 1;
}

export function resolveParameterChange(
  block: EffectBlock,
  model: string,
  param: string,
  rawValue: number | string,
  modelSourceBlock: EffectBlock,
): ParameterCommand | null {
  const value =
    typeof rawValue === "number"
      ? scaleToMidi(param, rawValue)
      : resolveIrOptionValue(param, rawValue);
  const modelKey = model.replace(/_([a-z])/g, (group) => group[1].toUpperCase());
  const knobIndex = resolveKnobIndex(
    block,
    modelSourceBlock,
    modelKey,
    param,
  );
  if (knobIndex === -1) return null;

  const blockKnobs = CC_MAPPING_DICT.knob[block] as Record<number, number>;
  const cc = blockKnobs?.[knobIndex];
  return cc === undefined ? null : { cc, value, knobIndex };
}
