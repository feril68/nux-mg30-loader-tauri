import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";
import {
  applyBlockModelChangeToConfig,
  applyBypassToggleToConfig,
  applyBlockParamChangeToConfig,
  applyChainReorderToConfig,
  applyIrMicChangeToConfig,
  applySwapToggleToConfig,
} from "$lib/mg30/configMutations";
import { getBlockModelName, irCabinetHasMic } from "$lib/mg30/blockHelpers";
import { getModelSourceBlock } from "$lib/mg30/swap";
import { mg30Store } from "$lib/mg30/mg30State.svelte";

/**
 * What the block editor needs from the editor it belongs to. Keeping this an
 * interface (instead of reaching into history directly) is what lets block
 * editing live in its own module.
 */
export interface BlockEditorHost {
  currentConfig(): MG30FullConfig | null;
  commitConfig(config: MG30FullConfig): void;
  stageConfig(config: MG30FullConfig): void;
  commitSliderSnapshot(): void;
}

/**
 * Signal-chain and per-block edits: apply a mutation to the parsed config, then
 * mirror the change to the pedal when live CC is on.
 */
export class BlockEditorController {
  private host: BlockEditorHost;

  constructor(host: BlockEditorHost) {
    this.host = host;
  }

  reorderChain(sourceBlock: EffectBlock, targetBlock: EffectBlock) {
    const config = this.host.currentConfig();
    if (!config) return;
    const nextConfig = applyChainReorderToConfig(config, sourceBlock, targetBlock);
    if (nextConfig) this.host.commitConfig(nextConfig);
  }

  toggleSwap(block: EffectBlock, nextSwap: boolean) {
    const config = this.host.currentConfig();
    if (!config) return;
    const nextConfig = applySwapToggleToConfig(config, block, nextSwap);
    if (nextConfig) this.host.commitConfig(nextConfig);
  }

  /** Turns a block on/off on the pedal; the model and its values are kept. */
  toggleBypass(block: EffectBlock, nextBypass: boolean) {
    const config = this.host.currentConfig();
    if (!config) return;

    const currentBlockCfg = config[block];
    const nextConfig = applyBypassToggleToConfig(config, block, nextBypass);
    if (!nextConfig) return;

    this.host.commitConfig(nextConfig);

    const modelName = getBlockModelName(block, currentBlockCfg);
    if (!modelName) return;

    const sourceBlock = getModelSourceBlock(block, currentBlockCfg);
    mg30Store.setBlockModel(block, modelName, sourceBlock, nextBypass);
  }

  changeBlockModel(block: EffectBlock, newModel: string) {
    const config = this.host.currentConfig();
    if (!config) return;

    const currentBlockCfg = config[block];
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg);
    const nextConfig = applyBlockModelChangeToConfig(config, block, newModel, sourceBlock);
    this.host.commitConfig(nextConfig);

    if (block === "ir") {
      if (!newModel) return;
      mg30Store.setBlockModel("ir", newModel, "ir");
      if (irCabinetHasMic(newModel)) {
        const nextMicType = currentBlockCfg?.micConfig?.irMicType || "s57";
        const nextMicPos = currentBlockCfg?.micConfig?.irMicPosition || "center";
        mg30Store.setBlockParam("ir", newModel, "irMicType", nextMicType, "ir");
        mg30Store.setBlockParam("ir", newModel, "irMicPosition", nextMicPos, "ir");
      }
      return;
    }

    if (newModel) {
      mg30Store.setBlockModel(block, newModel, sourceBlock);
    }
  }

  changeIrMic(field: "irMicType" | "irMicPosition", value: string) {
    const config = this.host.currentConfig();
    if (!config) return;

    const cabModel = getBlockModelName("ir", config.ir);
    const nextConfig = applyIrMicChangeToConfig(config, field, value);
    if (!nextConfig || !cabModel) return;

    this.host.commitConfig(nextConfig);
    mg30Store.setBlockParam("ir", cabModel, field, value, "ir");
  }

  changeBlockParam(block: EffectBlock, paramKey: string, rawValue: number, recordHistory = true) {
    const config = this.host.currentConfig();
    if (!config) return;

    const currentBlockCfg = config[block];
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg);
    const nextConfig = applyBlockParamChangeToConfig(config, block, paramKey, rawValue);
    if (!nextConfig) return;

    if (recordHistory) {
      this.host.commitConfig(nextConfig);
    } else {
      this.host.stageConfig(nextConfig);
    }

    if (block === "ir") {
      const cabModel = getBlockModelName("ir", currentBlockCfg);
      if (cabModel) {
        mg30Store.setBlockParam("ir", cabModel, paramKey, rawValue, "ir");
      }
      return;
    }

    const modelName = getBlockModelName(block, currentBlockCfg);
    if (modelName) {
      mg30Store.setBlockParam(block, modelName, paramKey, rawValue, sourceBlock);
    }
  }

  commitSliderHistory() {
    this.host.commitSliderSnapshot();
  }
}
