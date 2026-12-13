<script lang="ts">
  import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";
  import { getBlockModelName } from "$lib/mg30/blockHelpers";
  import { BLOCK_LABELS } from "$lib/mg30/constants";

  interface Props {
    chainBlocks: EffectBlock[];
    parsedConfig: MG30FullConfig | null;
    selectedBlock: EffectBlock | null;
    onSelectBlock: (block: EffectBlock | null) => void;
    onReorder: (sourceBlock: EffectBlock, targetBlock: EffectBlock) => void;
  }

  let { chainBlocks, parsedConfig, selectedBlock, onSelectBlock, onReorder }: Props = $props();

  let draggedBlock = $state<EffectBlock | null>(null);
  let dragOverBlock = $state<EffectBlock | null>(null);
  let isDraggingActive = $state(false);
  let pointerStartX = 0;
  let pointerStartY = 0;

  let blockCount = $derived(String(chainBlocks.length).padStart(2, "0"));

  function getBlockSummary(block: EffectBlock): {
    model: string;
    active: boolean;
    swapped: boolean;
  } {
    const cfg = parsedConfig?.[block];
    const model = getBlockModelName(block, cfg);
    if (!cfg) return { model: "OFF", active: false, swapped: false };
    const bypassed = cfg.bypass === true;
    return {
      model: bypassed ? "OFF" : model || "OFF",
      active: Boolean(model) && !bypassed,
      swapped: block === "ir" ? false : Boolean(cfg.isSwap),
    };
  }

  // A drag that ends on another pill produces a trailing click; ignore it so the
  // block does not also toggle open.
  let ignoreClicksUntil = 0;

  function handlePillPointerDown(event: PointerEvent, block: EffectBlock) {
    if (event.button !== 0 || !parsedConfig) return;
    draggedBlock = block;
    dragOverBlock = null;
    isDraggingActive = false;
    ignoreClicksUntil = 0;
    pointerStartX = event.clientX;
    pointerStartY = event.clientY;

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!draggedBlock) return;
      const dx = Math.abs(moveEvent.clientX - pointerStartX);
      const dy = Math.abs(moveEvent.clientY - pointerStartY);
      if (dx > 5 || dy > 5) {
        isDraggingActive = true;
      }
      if (!isDraggingActive) return;

      const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const targetPill = el?.closest("[data-chain-block]") as HTMLElement | null;
      const hovered = (targetPill?.dataset.chainBlock as EffectBlock | undefined) ?? null;
      dragOverBlock = hovered && hovered !== draggedBlock ? hovered : null;
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      const sourceBlock = draggedBlock;
      const targetBlock = dragOverBlock;
      const wasDrag = isDraggingActive;

      draggedBlock = null;
      dragOverBlock = null;
      isDraggingActive = false;

      if (!wasDrag) return;

      ignoreClicksUntil = performance.now() + 150;
      if (sourceBlock && targetBlock) {
        onReorder(sourceBlock, targetBlock);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }

  // Selection is a click so that Enter/Space on a focused pill works too.
  function handlePillClick(block: EffectBlock) {
    if (performance.now() < ignoreClicksUntil) return;
    onSelectBlock(selectedBlock === block ? null : block);
  }

  /** Left/right arrows move the focused block through the chain. */
  function handlePillKeydown(event: KeyboardEvent, block: EffectBlock) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const index = chainBlocks.indexOf(block);
    const target = chainBlocks[index + (event.key === "ArrowLeft" ? -1 : 1)];
    if (!target) return;
    event.preventDefault();
    onReorder(block, target);
  }
</script>

<div class="chain">
  <div class="chain-head">
    <span class="eyebrow">Signal chain</span>
    <span class="chain-count num">{blockCount} BLOCKS</span>
  </div>
  <div class="chain-strip" role="group" aria-label="Signal chain">
    {#each chainBlocks as block, index (block)}
      {@const info = getBlockSummary(block)}
      <button
        type="button"
        class="chain-pill"
        data-chain-block={block}
        class:active={info.active}
        class:selected={selectedBlock === block}
        class:dragging={draggedBlock === block && isDraggingActive}
        class:drag-over={dragOverBlock === block && draggedBlock !== block}
        disabled={!parsedConfig}
        aria-pressed={selectedBlock === block}
        aria-label={`${BLOCK_LABELS[block]} ${info.swapped ? "SWP " : ""}${info.model}, ${
          index + 1
        } of ${chainBlocks.length}. Activate to edit, arrow keys move it in the chain.`}
        onpointerdown={(e) => handlePillPointerDown(e, block)}
        onclick={() => handlePillClick(block)}
        onkeydown={(e) => handlePillKeydown(e, block)}
        title={`${BLOCK_LABELS[block]}: ${info.model} (Click to edit, drag or use arrows to reorder)`}
      >
        <span class="pill-top">
          <span class="pill-led" aria-hidden="true"></span>
          <span class="pill-block">{BLOCK_LABELS[block]}</span>
          {#if info.swapped}
            <span class="pill-swap">SWP</span>
          {/if}
        </span>
        <span class="pill-model" class:is-off={!info.active}>{info.model}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .chain {
    flex-shrink: 0;
    margin-bottom: 12px;
  }
  .chain-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px 5px;
  }
  .chain-count {
    font-size: 9px;
    letter-spacing: 0.12em;
    color: var(--ink-3);
  }
  .chain-strip {
    display: grid;
    /* Fits whatever chainOrder holds: the default nine blocks, or ten when a
       patch includes the wah in its chain. */
    grid-template-columns: repeat(auto-fit, minmax(78px, 1fr));
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #101314);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 4%),
      0 1px 0 rgb(0 0 0 / 40%);
    overflow: hidden;
  }
  .chain-pill {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
    padding: 8px 9px 9px;
    border: 0;
    border-left: 1px solid var(--line-soft);
    background: transparent;
    cursor: grab;
    user-select: none;
    touch-action: none;
    text-align: left;
    transition:
      background 0.13s ease,
      box-shadow 0.13s ease,
      color 0.13s ease;
  }
  .chain-pill:first-child {
    border-left: 0;
  }
  .chain-pill + .chain-pill {
    box-shadow: inset 1px 0 0 rgb(255 255 255 / 2%);
  }
  /* Connector chevrons sitting in the cell gap */
  .chain-pill:not(:last-child)::after {
    content: "";
    position: absolute;
    right: 4px;
    top: 50%;
    width: 4px;
    height: 4px;
    margin-top: -3px;
    border-top: 1px solid #3f474b;
    border-right: 1px solid #3f474b;
    transform: rotate(45deg);
    pointer-events: none;
  }
  .chain-pill:hover:enabled {
    background: rgb(255 255 255 / 3%);
  }
  .chain-pill:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .chain-pill.selected {
    background: linear-gradient(180deg, rgb(229 160 60 / 13%), rgb(229 160 60 / 3%));
    box-shadow:
      inset 0 0 0 1px var(--amber-edge),
      inset 0 2px 0 var(--amber);
  }
  .chain-pill.dragging {
    opacity: 0.35;
    cursor: grabbing;
  }
  .chain-pill.drag-over {
    background: rgb(229 160 60 / 16%);
    box-shadow:
      inset 0 0 0 1px var(--amber),
      inset 0 2px 0 var(--amber);
  }
  .pill-top {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .pill-led {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
    background: #2c3235;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 55%);
    transition:
      background 0.15s ease,
      box-shadow 0.15s ease;
  }
  .chain-pill.active .pill-led {
    background: var(--amber);
    box-shadow:
      0 0 0 1px rgb(0 0 0 / 40%),
      0 0 5px rgb(229 160 60 / 55%);
  }
  .chain-pill.selected .pill-led {
    background: var(--amber-hi);
  }
  .pill-block {
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: var(--ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chain-pill.active .pill-block {
    color: var(--ink-2);
  }
  .chain-pill.selected .pill-block {
    color: var(--ink);
  }
  .pill-swap {
    margin-left: auto;
    padding: 0 3px;
    border: 1px solid rgb(229 160 60 / 35%);
    border-radius: 2px;
    color: var(--amber);
    font-family: var(--font-ui);
    font-size: 7.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
    line-height: 12px;
  }
  .pill-model {
    width: 100%;
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chain-pill.active .pill-model {
    color: var(--ink);
  }
  .pill-model.is-off {
    color: var(--ink-3);
    letter-spacing: 0.1em;
  }
</style>
