<script lang="ts">
  import { onMount } from "svelte";
  import { MODEL_BASE_DICT, BLOCK_LABELS } from "$lib/mg30/constants";
  import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";
  import {
    getActiveParamsForConfigBlock,
    getAvailableModelsForBlock,
    getBlockModelName,
    irCabinetHasMic,
  } from "$lib/mg30/blockHelpers";
  import { getSwapTargetBlock, isSwappableBlock } from "$lib/mg30/swap";

  interface Props {
    block: EffectBlock;
    config: MG30FullConfig;
    isConnected: boolean;
    isLiveCCEnabled: boolean;
    onClose: () => void;
    onModelChange: (block: EffectBlock, newModel: string) => void;
    onSwapToggle: (block: EffectBlock, nextSwap: boolean) => void;
    onBypassToggle: (block: EffectBlock, nextBypass: boolean) => void;
    onIrMicChange: (field: "irMicType" | "irMicPosition", value: string) => void;
    onSliderInput: (block: EffectBlock, paramKey: string, rawValue: number) => void;
    onSliderCommit: () => void;
  }

  let {
    block,
    config,
    isConnected,
    isLiveCCEnabled,
    onClose,
    onModelChange,
    onSwapToggle,
    onBypassToggle,
    onIrMicChange,
    onSliderInput,
    onSliderCommit,
  }: Props = $props();

  const IR_MIC_TYPES = Object.keys(MODEL_BASE_DICT.ir.irMicType);
  const IR_MIC_POSITIONS = Object.keys(MODEL_BASE_DICT.ir.irMicPosition);

  let blockCfg = $derived(config[block]);
  let models = $derived(getAvailableModelsForBlock(block, blockCfg));
  let currentModel = $derived(getBlockModelName(block, blockCfg));
  let paramData = $derived(getActiveParamsForConfigBlock(config, block));
  let swapTarget = $derived(isSwappableBlock(block) ? getSwapTargetBlock(block) : null);

  let panelRef: HTMLElement | null = null;

  // Move focus into the panel so the dialog (and its label) is announced, and
  // hand focus back to the block's pill when it closes.
  onMount(() => {
    panelRef?.focus();
  });

  function closeAndRestoreFocus() {
    const pill = document.querySelector<HTMLElement>(`[data-chain-block="${block}"]`);
    onClose();
    pill?.focus();
  }

  function handlePanelKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndRestoreFocus();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<!-- role="dialog" on a div is the pattern the ARIA practices use; the panel is
     announced by its block label and moved into on open. -->
<section
  class="knob-drawer"
  role="dialog"
  aria-labelledby={`drawer-title-${block}`}
  tabindex="-1"
  bind:this={panelRef}
  onkeydown={handlePanelKeydown}
>
  <div class="drawer-header">
    <div class="drawer-title-group">
      <span class="drawer-flag" aria-hidden="true"></span>
      <span class="drawer-block" id={`drawer-title-${block}`}>{BLOCK_LABELS[block]}</span>
      <select
        class="drawer-model-select"
        data-testid="block-model-select"
        aria-label="Block model"
        value={currentModel}
        onchange={(e) => onModelChange(block, (e.target as HTMLSelectElement).value)}
      >
        {#if !currentModel}
          <option value="" disabled>— pick a model —</option>
        {/if}
        {#each models as m (m)}
          <option value={m}>{m}</option>
        {/each}
      </select>

      {#if isSwappableBlock(block)}
        <label
          class="swap-toggle"
          title={`Borrow models from ${swapTarget ? BLOCK_LABELS[swapTarget] : ""}`}
        >
          <input
            type="checkbox"
            checked={Boolean(blockCfg?.isSwap)}
            onchange={(e) => onSwapToggle(block, (e.target as HTMLInputElement).checked)}
          />
          <span>SWAP {swapTarget ? `(${BLOCK_LABELS[swapTarget]})` : ""}</span>
        </label>
      {/if}

      <button
        type="button"
        class="bypass-toggle"
        class:is-bypassed={Boolean(blockCfg?.bypass)}
        aria-pressed={Boolean(blockCfg?.bypass)}
        title="Bypass this block on the pedal"
        disabled={!currentModel}
        data-testid="block-bypass-toggle"
        onclick={() => onBypassToggle(block, !blockCfg?.bypass)}
      >
        {blockCfg?.bypass ? "BYPASSED" : "ACTIVE"}
      </button>

      {#if block === "ir" && irCabinetHasMic(currentModel)}
        <select
          class="drawer-model-select drawer-model-select--narrow"
          aria-label="IR Mic Type"
          value={blockCfg?.micConfig?.irMicType || "s57"}
          onchange={(e) => onIrMicChange("irMicType", (e.target as HTMLSelectElement).value)}
        >
          {#each IR_MIC_TYPES as mic (mic)}
            <option value={mic}>{mic}</option>
          {/each}
        </select>

        <select
          class="drawer-model-select drawer-model-select--narrow"
          aria-label="IR Mic Position"
          value={blockCfg?.micConfig?.irMicPosition || "center"}
          onchange={(e) => onIrMicChange("irMicPosition", (e.target as HTMLSelectElement).value)}
        >
          {#each IR_MIC_POSITIONS as pos (pos)}
            <option value={pos}>{pos}</option>
          {/each}
        </select>
      {/if}
    </div>

    <div class="drawer-aside">
      <span class="live-badge" class:online={isConnected && isLiveCCEnabled}>
        <span
          class="led"
          class:led--on={isConnected && isLiveCCEnabled}
          class:led--amber={isConnected && !isLiveCCEnabled}
          class:led--danger={!isConnected}
          aria-hidden="true"
        ></span>
        {!isConnected ? "OFFLINE" : isLiveCCEnabled ? "LIVE CC" : "PREVIEW · LIVE CC OFF"}
      </span>
      <button
        type="button"
        class="drawer-close"
        aria-label="Close block editor"
        onclick={closeAndRestoreFocus}
      >
        ✕
      </button>
    </div>
  </div>

  {#if paramData.params.length > 0}
    <div class="sliders-grid" data-testid="block-sliders">
      {#each paramData.params as param (param.key)}
        {@const fillPct =
          param.max > param.min
            ? Math.min(
                100,
                Math.max(0, ((param.value - param.min) / (param.max - param.min)) * 100),
              )
            : 0}
        <label class="slider-item">
          <span class="slider-meta">
            <span class="param-name">{param.key}</span>
            <span class="param-val num">{param.value}</span>
          </span>
          <input
            type="range"
            min={param.min}
            max={param.max}
            step={param.step}
            value={param.value}
            style={`--fill: ${fillPct}%`}
            oninput={(e) =>
              onSliderInput(block, param.key, Number((e.target as HTMLInputElement).value))}
            onchange={onSliderCommit}
          />
        </label>
      {/each}
    </div>
  {:else}
    <div class="drawer-empty">Block bypassed or has no adjustable knobs.</div>
  {/if}
</section>

<style>
  .knob-drawer {
    flex-shrink: 0;
    margin-bottom: 12px;
    padding: 9px 12px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(#171b1d, #121516);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 4%),
      0 1px 0 rgb(0 0 0 / 30%);
  }
  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .drawer-title-group {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .drawer-flag {
    width: 3px;
    height: 15px;
    flex: none;
    border-radius: 1px;
    background: var(--amber);
    box-shadow: 0 0 6px rgb(229 160 60 / 45%);
  }
  .drawer-block {
    font-family: var(--font-ui);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.16em;
    color: var(--ink);
    margin-right: 2px;
  }
  .drawer-model-select {
    height: 28px;
    min-width: 168px;
    max-width: 240px;
    padding: 0 26px 0 9px;
    appearance: none;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background-color: var(--panel-lo);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='6' viewBox='0 0 9 6'%3E%3Cpath d='M1 1l3.5 3.5L8 1' fill='none' stroke='%23a5a29a' stroke-width='1.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 9px center;
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 55%);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 11.5px;
    outline: none;
    cursor: pointer;
    transition: border-color 0.12s ease;
  }
  .drawer-model-select--narrow {
    min-width: 96px;
    max-width: 120px;
    font-family: var(--font-body);
    font-size: 11.5px;
  }
  .drawer-model-select:hover {
    border-color: var(--line-strong);
  }
  .drawer-model-select:focus {
    border-color: var(--amber-edge);
  }
  .swap-toggle {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    cursor: pointer;
    user-select: none;
    transition:
      color 0.12s ease,
      border-color 0.12s ease;
  }
  .swap-toggle:hover {
    color: var(--ink-2);
    border-color: var(--line-strong);
  }
  .bypass-toggle {
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    color: var(--ink-2);
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    cursor: pointer;
    transition:
      color 0.12s ease,
      border-color 0.12s ease,
      background 0.12s ease;
  }
  .bypass-toggle:hover:enabled {
    color: var(--ink);
    border-color: var(--line-strong);
  }
  .bypass-toggle.is-bypassed {
    color: var(--amber);
    border-color: var(--amber-edge);
    background: var(--amber-soft, rgba(229, 160, 60, 0.08));
  }
  .bypass-toggle:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .swap-toggle input[type="checkbox"] {
    appearance: none;
    position: relative;
    width: 22px;
    height: 12px;
    margin: 0;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: #0a0c0d;
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 60%);
    cursor: pointer;
    transition:
      background 0.15s ease,
      border-color 0.15s ease;
  }
  .swap-toggle input[type="checkbox"]::after {
    content: "";
    position: absolute;
    top: 1px;
    left: 1px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #545b5f;
    transition:
      transform 0.15s ease,
      background 0.15s ease;
  }
  .swap-toggle input[type="checkbox"]:checked {
    background: rgb(229 160 60 / 22%);
    border-color: var(--amber-edge);
  }
  .swap-toggle input[type="checkbox"]:checked::after {
    transform: translateX(10px);
    background: var(--amber);
    box-shadow: 0 0 5px rgb(229 160 60 / 60%);
  }
  .swap-toggle:has(input:checked) {
    color: var(--ink-2);
  }
  .drawer-aside {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }
  .live-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.13em;
    color: var(--ink-3);
    white-space: nowrap;
  }
  .live-badge.online {
    color: var(--ink-2);
  }
  .drawer-close {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--r-1);
    background: transparent;
    color: var(--ink-3);
    font-size: 11px;
    line-height: 1;
    cursor: pointer;
    transition:
      color 0.12s ease,
      border-color 0.12s ease,
      background 0.12s ease;
  }
  .drawer-close:hover {
    color: var(--ink);
    border-color: var(--line);
    background: var(--panel-hi);
  }
  .sliders-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 2px 18px;
    margin-top: 9px;
    padding-top: 8px;
    border-top: 1px solid var(--line-soft);
  }
  .slider-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .slider-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }
  .param-name {
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .param-val {
    font-size: 10.5px;
    color: var(--amber);
  }
  .slider-item:hover .param-name {
    color: var(--ink-2);
  }
  .drawer-empty {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--line-soft);
    font-size: 11.5px;
    color: var(--ink-3);
  }
  @media (max-width: 860px) {
    .sliders-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
