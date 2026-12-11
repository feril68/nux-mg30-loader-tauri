<script lang="ts">
  import { MODEL_BASE_DICT } from '$lib/mg30/constants'
  import type { EffectBlock, MG30FullConfig } from '$lib/mg30/types/mg30'
  import {
    getActiveParamsForConfigBlock,
    getAvailableModelsForBlock,
    getBlockModelName,
    irCabinetHasMic
  } from '$lib/mg30/blockHelpers'
  import { getSwapTargetBlock, isSwappableBlock } from '$lib/mg30/swap'

  interface Props {
    block: EffectBlock
    config: MG30FullConfig
    isConnected: boolean
    onClose: () => void
    onModelChange: (block: EffectBlock, newModel: string) => void
    onSwapToggle: (block: EffectBlock, nextSwap: boolean) => void
    onIrMicChange: (field: 'irMicType' | 'irMicPosition', value: string) => void
    onSliderInput: (block: EffectBlock, paramKey: string, rawValue: number) => void
  }

  let {
    block,
    config,
    isConnected,
    onClose,
    onModelChange,
    onSwapToggle,
    onIrMicChange,
    onSliderInput
  }: Props = $props()

  const BLOCK_LABELS: Record<EffectBlock, string> = {
    noiseGate: 'GATE',
    compressor: 'COMP',
    efx: 'EFX',
    amp: 'AMP',
    ir: 'IR CAB',
    eq: 'EQ',
    mod: 'MOD',
    delay: 'DLY',
    reverb: 'RVB',
    wah: 'WAH'
  }

  const IR_MIC_TYPES = Object.keys(MODEL_BASE_DICT.ir.irMicType)
  const IR_MIC_POSITIONS = Object.keys(MODEL_BASE_DICT.ir.irMicPosition)

  let blockCfg = $derived(config[block])
  let models = $derived(getAvailableModelsForBlock(block, blockCfg))
  let currentModel = $derived(getBlockModelName(block, blockCfg))
  let paramData = $derived(getActiveParamsForConfigBlock(config, block))
  let swapTarget = $derived(isSwappableBlock(block) ? getSwapTargetBlock(block) : null)
</script>

<div class="knob-drawer">
  <div class="drawer-header">
    <div class="drawer-title-group">
      <span class="drawer-block">{BLOCK_LABELS[block]}</span>
      <select
        class="drawer-model-select"
        value={currentModel}
        onchange={(e) => onModelChange(block, (e.target as HTMLSelectElement).value)}
      >
        <option value="">-- BYPASSED (OFF) --</option>
        {#each models as m (m)}
          <option value={m}>{m}</option>
        {/each}
      </select>

      {#if isSwappableBlock(block)}
        <label
          class="swap-toggle"
          title={`Borrow models from ${swapTarget ? BLOCK_LABELS[swapTarget] : ''}`}
        >
          <input
            type="checkbox"
            checked={Boolean(blockCfg?.isSwap)}
            onchange={(e) => onSwapToggle(block, (e.target as HTMLInputElement).checked)}
          />
          <span>SWAP {swapTarget ? `(${BLOCK_LABELS[swapTarget]})` : ''}</span>
        </label>
      {/if}

      {#if block === 'ir' && irCabinetHasMic(currentModel)}
        <select
          class="drawer-model-select"
          aria-label="IR Mic Type"
          value={blockCfg?.micConfig?.irMicType || 's57'}
          onchange={(e) => onIrMicChange('irMicType', (e.target as HTMLSelectElement).value)}
        >
          {#each IR_MIC_TYPES as mic (mic)}
            <option value={mic}>{mic}</option>
          {/each}
        </select>

        <select
          class="drawer-model-select"
          aria-label="IR Mic Position"
          value={blockCfg?.micConfig?.irMicPosition || 'center'}
          onchange={(e) =>
            onIrMicChange('irMicPosition', (e.target as HTMLSelectElement).value)}
        >
          {#each IR_MIC_POSITIONS as pos (pos)}
            <option value={pos}>{pos}</option>
          {/each}
        </select>
      {/if}

      <span class="live-badge" class:online={isConnected}>
        {isConnected ? '● LIVE CC' : '○ OFFLINE'}
      </span>
    </div>

    <button type="button" class="drawer-close" onclick={onClose}>✕</button>
  </div>

  {#if paramData.params.length > 0}
    <div class="sliders-grid">
      {#each paramData.params as param (param.key)}
        <label class="slider-item">
          <div class="slider-meta">
            <span class="param-name">{param.key}</span>
            <span class="param-val">{param.value}</span>
          </div>
          <input
            type="range"
            min={param.min}
            max={param.max}
            step={param.step}
            value={param.value}
            oninput={(e) =>
              onSliderInput(block, param.key, Number((e.target as HTMLInputElement).value))}
          />
        </label>
      {/each}
    </div>
  {:else}
    <div class="drawer-empty">Block bypassed or has no adjustable knobs.</div>
  {/if}
</div>

<style>
  .knob-drawer {
    background: #181b1a;
    border: 1px solid #2e4a3e;
    border-radius: 8px;
    padding: 8px 12px;
    margin-bottom: 8px;
  }
  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .drawer-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .drawer-block {
    color: #00ff9d;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.8px;
  }
  .drawer-model-select {
    background: #121212;
    color: #e4e4e4;
    border: 1px solid #3a3a3a;
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 0.78rem;
    outline: none;
  }
  .drawer-model-select:focus {
    border-color: #00ff9d;
  }
  .swap-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: #121212;
    border: 1px solid #3a3a3a;
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 0.72rem;
    font-weight: 700;
    color: #ffb84d;
    cursor: pointer;
    user-select: none;
  }
  .swap-toggle:hover {
    border-color: #ffb84d;
  }
  .swap-toggle input[type='checkbox'] {
    accent-color: #ffb84d;
    margin: 0;
    cursor: pointer;
  }
  .live-badge {
    font-size: 0.68rem;
    color: #777;
    letter-spacing: 0.5px;
  }
  .live-badge.online {
    color: #00ff9d;
  }
  .drawer-close {
    background: transparent;
    border: none;
    color: #8f8f8f;
    font-size: 0.85rem;
    cursor: pointer;
    padding: 2px 6px;
  }
  .drawer-close:hover {
    color: #fff;
  }
  .sliders-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px 14px;
  }
  .slider-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .slider-meta {
    display: flex;
    justify-content: space-between;
    font-size: 0.72rem;
  }
  .param-name {
    color: #bdbdbd;
  }
  .param-val {
    color: #00ff9d;
    font-family: 'Fira Code', monospace;
    font-weight: 600;
  }
  .slider-item input[type='range'] {
    width: 100%;
    accent-color: #00ff9d;
    cursor: pointer;
    height: 4px;
    margin: 2px 0;
  }
  .drawer-empty {
    font-size: 0.75rem;
    color: #8f8f8f;
    padding: 4px 0;
  }
</style>