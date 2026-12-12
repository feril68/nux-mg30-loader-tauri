<script lang="ts">
  import { onMount } from 'svelte'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import PresetLibraryBar from '$lib/components/PresetLibraryBar.svelte'
  import SignalChainStrip from '$lib/components/SignalChainStrip.svelte'
  import BlockEditorDrawer from '$lib/components/BlockEditorDrawer.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import { JsonLoaderController } from '$lib/mg30/jsonLoaderController.svelte'

  const ctrl = $state(new JsonLoaderController())

  onMount(() => {
    ctrl.mount()
  })

  $effect(() => {
    ctrl.syncActivePreset()
  })
</script>

<MG30PageLayout title="MG-30 : JSON LOADER">
  {#snippet content()}
    <PresetLibraryBar
      savedPresets={ctrl.presets.savedPresets}
      bind:selectedPresetId={ctrl.presets.selectedPresetId}
      bind:presetNameInput={ctrl.presets.presetNameInput}
      disabledSelect={mg30Store.appState === 'loading'}
      disableActions={mg30Store.appState === 'loading'}
      disableLoad={!mg30Store.isConnected}
      isConnected={mg30Store.isConnected}
      isLiveCCEnabled={mg30Store.liveCCEnabled}
      disableSave={!!ctrl.warningState.message}
      disableExport={!!ctrl.warningState.message}
      canUndo={ctrl.canUndo}
      canRedo={ctrl.canRedo}
      canReset={ctrl.canReset}
      onSelectPreset={(id) => ctrl.selectPreset(id)}
      onNameInput={(name) => (ctrl.presets.presetNameInput = name)}
      onSave={() => ctrl.saveCurrentPreset()}
      onDelete={(id) => ctrl.deleteSelectedPreset(id)}
      onPreview={() => ctrl.previewSelectedPreset()}
      onLoad={() => ctrl.loadSelectedPreset()}
      onImportFile={(file) => ctrl.importFile(file)}
      onExport={() => ctrl.exportJson()}
      onUndo={() => ctrl.undo()}
      onRedo={() => ctrl.redo()}
      onReset={() => ctrl.resetToPresetBaseline()}
    />
    <SignalChainStrip
      chainBlocks={ctrl.chainBlocks}
      parsedConfig={ctrl.warningState.parsedConfig}
      selectedBlock={ctrl.selectedBlock}
      onSelectBlock={(block) => (ctrl.selectedBlock = block)}
      onReorder={(src, dst) => ctrl.reorderChain(src, dst)}
    />
    {#if ctrl.selectedBlock && ctrl.warningState.parsedConfig}
      <BlockEditorDrawer
        block={ctrl.selectedBlock}
        config={ctrl.warningState.parsedConfig}
        isConnected={mg30Store.isConnected}
        isLiveCCEnabled={mg30Store.liveCCEnabled}
        onClose={() => (ctrl.selectedBlock = null)}
        onModelChange={(block, model) => ctrl.changeBlockModel(block, model)}
        onSwapToggle={(block, nextSwap) => ctrl.toggleSwap(block, nextSwap)}
        onIrMicChange={(field, value) => ctrl.changeIrMic(field, value)}
        onSliderInput={(block, key, val) => ctrl.changeBlockParam(block, key, val, false)}
        onSliderCommit={() => ctrl.commitSliderHistory()}
      />
    {/if}
    <div class="editor-container">
      <textarea
        bind:value={ctrl.jsonText}
        spellcheck="false"
        class="json-area"
        onpaste={(e) => ctrl.handlePaste(e)}
        onblur={() => ctrl.tryFormatEditorJson()}
        onkeydown={(e) => ctrl.handleEditorKeydown(e)}
      ></textarea>
      <div class="editor-meta">
        <div
          class="editor-warning"
          class:is-visible={!!ctrl.warningState.message}
          class:is-error={ctrl.warningState.level === 'error'}
          class:is-warning={ctrl.warningState.level === 'warning'}
        >
          {#if ctrl.warningState.level === 'error'}⛔ {/if}
          {#if ctrl.warningState.level === 'warning'}⚠ {/if}
          {ctrl.warningState.message || '\u00A0'}
        </div>
        <div class="editor-hint">Click block: sliders · Drag: reorder · Undo/Redo: Ctrl+Z/Y · Format: Ctrl+Shift+F</div>
      </div>
    </div>
  {/snippet}
  {#snippet footer()}
    <MG30FooterActions
      loadLabel="LOAD TO DEVICE"
      resetLabel="RESET BYPASS"
      disableReset={!mg30Store.isConnected || mg30Store.isResettingBypass}
      disableLoad={!ctrl.canLoadToDevice}
      onReset={() => mg30Store.resetAllBypass()}
      onLoad={() => ctrl.loadToDevice()}
    />
  {/snippet}
</MG30PageLayout>

<style>
  .editor-container {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    margin-bottom: 10px;
  }
  .json-area {
    width: 100%;
    flex: 1;
    min-height: 0;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 8px;
    padding: 12px;
    font-family: 'Fira Code', monospace;
    font-size: 13px;
    resize: none;
    box-sizing: border-box;
    outline: none;
  }
  .json-area:focus {
    border-color: #00ff9d;
  }
  .editor-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 6px;
    min-height: 16px;
  }
  .editor-hint {
    font-size: 11px;
    color: #8f8f8f;
    white-space: nowrap;
  }
  .editor-warning {
    font-size: 11px;
    color: #8f8f8f;
    visibility: hidden;
  }
  .editor-warning.is-visible {
    visibility: visible;
  }
  .editor-warning.is-error {
    color: #d4d4d4;
    font-weight: 600;
  }
  .editor-warning.is-warning {
    color: #ffe600;
  }
</style>