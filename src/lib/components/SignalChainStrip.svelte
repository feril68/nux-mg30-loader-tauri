<script lang="ts">
  import type { EffectBlock, MG30FullConfig } from '$lib/mg30/types/mg30'
  import { getBlockModelName } from '$lib/mg30/blockHelpers'

  interface Props {
    chainBlocks: EffectBlock[]
    parsedConfig: MG30FullConfig | null
    selectedBlock: EffectBlock | null
    onSelectBlock: (block: EffectBlock | null) => void
    onReorder: (sourceBlock: EffectBlock, targetBlock: EffectBlock) => void
  }

  let { chainBlocks, parsedConfig, selectedBlock, onSelectBlock, onReorder }: Props = $props()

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

  let draggedBlock = $state<EffectBlock | null>(null)
  let dragOverBlock = $state<EffectBlock | null>(null)
  let isDraggingActive = $state(false)
  let pointerStartX = 0
  let pointerStartY = 0

  function getBlockSummary(block: EffectBlock): { model: string; active: boolean; swapped: boolean } {
    const cfg = parsedConfig?.[block]
    const model = getBlockModelName(block, cfg)
    if (!cfg) return { model: 'OFF', active: false, swapped: false }
    return {
      model: model || 'OFF',
      active: Boolean(model),
      swapped: block === 'ir' ? false : Boolean(cfg.isSwap)
    }
  }

  function handlePillPointerDown(event: PointerEvent, block: EffectBlock) {
    if (event.button !== 0 || !parsedConfig) return
    draggedBlock = block
    dragOverBlock = null
    isDraggingActive = false
    pointerStartX = event.clientX
    pointerStartY = event.clientY

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!draggedBlock) return
      const dx = Math.abs(moveEvent.clientX - pointerStartX)
      const dy = Math.abs(moveEvent.clientY - pointerStartY)
      if (dx > 5 || dy > 5) {
        isDraggingActive = true
      }
      if (!isDraggingActive) return

      const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
      const targetPill = el?.closest('[data-chain-block]') as HTMLElement | null
      const hovered = (targetPill?.dataset.chainBlock as EffectBlock | undefined) ?? null
      dragOverBlock = hovered && hovered !== draggedBlock ? hovered : null
    }

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)

      const sourceBlock = draggedBlock
      const targetBlock = dragOverBlock
      const wasDrag = isDraggingActive

      draggedBlock = null
      dragOverBlock = null
      isDraggingActive = false

      if (!wasDrag) {
        onSelectBlock(selectedBlock === block ? null : block)
        return
      }

      if (sourceBlock && targetBlock) {
        onReorder(sourceBlock, targetBlock)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }
</script>

<div class="chain-strip" role="list" aria-label="Signal Chain Blocks">
  {#each chainBlocks as block (block)}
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
      onpointerdown={(e) => handlePillPointerDown(e, block)}
      title={`${BLOCK_LABELS[block]}: ${info.model} (Click to edit, drag to reorder)`}
    >
      <span class="pill-top">
        <span class="pill-block">{BLOCK_LABELS[block]}</span>
        {#if info.swapped}
          <span class="pill-swap">SWP</span>
        {/if}
      </span>
      <span class="pill-model">{info.model}</span>
    </button>
  {/each}
</div>

<style>
  .chain-strip {
    display: grid;
    grid-template-columns: repeat(9, minmax(0, 1fr));
    gap: 5px;
    margin-bottom: 8px;
  }
  .chain-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    background: #181818;
    border: 1px solid #2e2e2e;
    border-radius: 6px;
    padding: 5px 6px;
    cursor: grab;
    user-select: none;
    touch-action: none;
    text-align: left;
    transition: border-color 0.15s ease, background 0.15s ease, transform 0.12s ease;
  }
  .chain-pill.active {
    background: #18231f;
    border-color: #2f5e4b;
  }
  .chain-pill:hover:enabled {
    border-color: #00ff9d;
  }
  .chain-pill.selected {
    border-color: #00ff9d;
    background: #1d2e27;
    box-shadow: 0 0 0 1px #00ff9d44;
  }
  .chain-pill:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .chain-pill.dragging {
    opacity: 0.4;
    cursor: grabbing;
  }
  .chain-pill.drag-over {
    border-color: #00ff9d;
    border-style: dashed;
    background: #1a2d25;
    transform: translateY(-1px);
  }
  .pill-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.5px;
    color: #8f8f8f;
  }
  .chain-pill.active .pill-top {
    color: #00ff9d;
  }
  .pill-swap {
    background: #332712;
    color: #ffb84d;
    border-radius: 3px;
    padding: 0 3px;
    font-size: 0.58rem;
  }
  .pill-model {
    width: 100%;
    font-size: 0.72rem;
    color: #6e6e6e;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chain-pill.active .pill-model {
    color: #e4e4e4;
  }
</style>