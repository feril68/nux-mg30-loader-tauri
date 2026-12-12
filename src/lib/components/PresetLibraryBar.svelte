<script lang="ts">
  import type { SavedPreset } from '$lib/mg30/presetLibrary'

  interface Props {
    savedPresets: SavedPreset[]
    selectedPresetId: string
    presetNameInput: string
    disabledSelect?: boolean
    disableSave?: boolean
    disableExport?: boolean
    disableActions?: boolean
    disableLoad?: boolean
    isConnected: boolean
    isLiveCCEnabled: boolean
    canUndo: boolean
    canRedo: boolean
    canReset: boolean
    onSelectPreset: (id: string) => void
    onNameInput: (name: string) => void
    onSave: () => void
    onDelete: (id: string) => void
    onPreview: () => void
    onLoad: () => void
    onImportFile: (file: File) => void
    onExport: () => void
    onUndo: () => void
    onRedo: () => void
    onReset: () => void
  }

  let {
    savedPresets,
    selectedPresetId = $bindable(),
    presetNameInput = $bindable(),
    disabledSelect = false,
    disableSave = false,
    disableExport = false,
    disableActions = false,
    disableLoad = false,
    isConnected,
    isLiveCCEnabled,
    canUndo,
    canRedo,
    canReset,
    onSelectPreset,
    onNameInput,
    onSave,
    onDelete,
    onPreview,
    onLoad,
    onImportFile,
    onExport,
    onUndo,
    onRedo,
    onReset
  }: Props = $props()

  let fileInputRef: HTMLInputElement | null = null
  let dropdownRef: HTMLDivElement | null = null
  let isPresetMenuOpen = $state(false)
  let selectedPresetName = $derived(
    savedPresets.find((preset) => preset.id === selectedPresetId)?.name ??
      (selectedPresetId ? 'Preset unavailable' : 'Default preset')
  )

  function selectPreset(id: string) {
    selectedPresetId = id
    onSelectPreset(id)
  }

  function previewPreset(id: string) {
    selectPreset(id)
    onPreview()
    isPresetMenuOpen = false
  }

  function loadPreset(id: string) {
    selectPreset(id)
    onLoad()
    isPresetMenuOpen = false
  }

  function deletePreset(id: string) {
    onDelete(id)
  }

  function handleWindowClick(event: MouseEvent) {
    if (
      isPresetMenuOpen &&
      dropdownRef &&
      event.target instanceof Node &&
      !dropdownRef.contains(event.target)
    ) {
      isPresetMenuOpen = false
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') isPresetMenuOpen = false
  }

  function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) {
      onImportFile(file)
    }
    input.value = ''
  }
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<div class="library-bar">
  <div class="preset-row">
    <div class="preset-dropdown" bind:this={dropdownRef}>
      <button
        type="button"
        class="preset-dropdown-trigger"
        aria-expanded={isPresetMenuOpen}
        aria-controls="preset-menu"
        aria-label={`Choose preset. Current: ${selectedPresetName}`}
        disabled={disabledSelect}
        onclick={() => (isPresetMenuOpen = !isPresetMenuOpen)}
      >
        <span class="trigger-label">PRESET</span>
        <span class="selected-preset" title={selectedPresetName}>{selectedPresetName}</span>
        <span class="dropdown-chevron" aria-hidden="true">{isPresetMenuOpen ? '▲' : '▼'}</span>
      </button>

      {#if isPresetMenuOpen}
        <div class="preset-menu" id="preset-menu">
          <div class="preset-menu-heading">
            <strong>Choose a preset</strong>
            <span>Preview or load it to continue</span>
          </div>
          <div class="preset-menu-row" class:selected={selectedPresetId === ''} data-preset-id="default">
            <span class="preset-name">Default preset</span>
            <button
              type="button"
              class="preset-action"
              disabled={disableActions}
              aria-label="Preview default preset"
              onclick={() => previewPreset('')}
            >
              PREVIEW
            </button>
            <button
              type="button"
              class="preset-action primary"
              disabled={disableActions || disableLoad}
              aria-label="Load default preset"
              onclick={() => loadPreset('')}
            >
              LOAD
            </button>
          </div>
          {#each savedPresets as preset (preset.id)}
            <div
              class="preset-menu-row"
              class:selected={selectedPresetId === preset.id}
              data-preset-id={preset.id}
            >
              <span class="preset-name">{preset.name}</span>
              <button
                type="button"
                class="preset-action"
                disabled={disableActions}
                aria-label={`Preview ${preset.name}`}
                onclick={() => previewPreset(preset.id)}
              >
                PREVIEW
              </button>
              <button
                type="button"
                class="preset-action primary"
                disabled={disableActions || disableLoad}
                aria-label={`Load ${preset.name}`}
                onclick={() => loadPreset(preset.id)}
              >
                LOAD
              </button>
              <button
                type="button"
                class="preset-action danger"
                disabled={disableActions}
                aria-label={`Delete ${preset.name}`}
                onclick={() => deletePreset(preset.id)}
              >
                DELETE
              </button>
            </div>
          {:else}
            <p class="empty-preset-list">No saved presets yet.</p>
          {/each}
        </div>
      {/if}
    </div>
    <span class="live-state" class:enabled={isConnected && isLiveCCEnabled}>
      {!isConnected ? 'OFFLINE' : isLiveCCEnabled ? 'LIVE CC ENABLED' : 'PREVIEW · LIVE CC OFF'}
    </span>
  </div>

  <div class="library-tools">
    <input
      bind:value={presetNameInput}
      oninput={(e) => onNameInput((e.target as HTMLInputElement).value)}
      type="text"
      placeholder="Preset name..."
      class="lib-input"
    />

    <button type="button" class="lib-btn" disabled={disableSave} onclick={onSave}>SAVE</button>
    <button type="button" class="lib-btn" onclick={() => fileInputRef?.click()}>IMPORT</button>
    <button type="button" class="lib-btn" disabled={disableExport} onclick={onExport}>EXPORT</button>

    <span class="toolbar-divider"></span>

    <button
      type="button"
      class="lib-btn"
      disabled={!canUndo}
      onclick={onUndo}
      title="Undo (Ctrl/Cmd + Z)"
    >
      UNDO
    </button>
    <button
      type="button"
      class="lib-btn"
      disabled={!canRedo}
      onclick={onRedo}
      title="Redo (Ctrl/Cmd + Y)"
    >
      REDO
    </button>
    <button
      type="button"
      class="lib-btn danger"
      disabled={!canReset || disableActions}
      onclick={onReset}
      title="Restore the editor's preset baseline and reload it to the device"
    >
      RESET
    </button>
  </div>

  <input
    bind:this={fileInputRef}
    type="file"
    accept=".json,application/json"
    style="display: none"
    onchange={handleFileChange}
  />
</div>

<style>
  .library-bar {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    margin-bottom: 8px;
  }
  .preset-row,
  .library-tools {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .live-state {
    color: #8f8f8f;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.5px;
    white-space: nowrap;
  }
  .preset-dropdown {
    position: relative;
    flex: 1;
    min-width: 260px;
  }
  .preset-dropdown-trigger {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 34px;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 5px;
    padding: 6px 10px;
    text-align: left;
    cursor: pointer;
  }
  .preset-dropdown-trigger:hover:enabled,
  .preset-dropdown-trigger[aria-expanded='true'] {
    border-color: #00ff9d;
  }
  .preset-dropdown-trigger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .trigger-label {
    color: #00ff9d;
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.8px;
  }
  .selected-preset {
    color: #d4d4d4;
    font-size: 0.78rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 70px;
    flex: 1;
  }
  .dropdown-chevron {
    color: #8f8f8f;
    font-size: 0.65rem;
  }
  .preset-menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 5px);
    left: 0;
    width: min(680px, calc(100vw - 48px));
    max-height: min(60vh, 430px);
    overflow: auto;
    background: #151817;
    border: 1px solid #365044;
    border-radius: 7px;
    box-shadow: 0 12px 30px rgb(0 0 0 / 55%);
    padding: 6px;
  }
  .preset-menu-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 10px 10px;
    border-bottom: 1px solid #2a332f;
  }
  .preset-menu-heading strong {
    color: #00ff9d;
    font-size: 0.78rem;
  }
  .preset-menu-heading span {
    color: #8f8f8f;
    font-size: 0.68rem;
  }
  .preset-menu-row {
    display: grid;
    grid-template-columns: minmax(100px, 1fr) auto auto auto;
    align-items: center;
    gap: 7px;
    padding: 6px;
    border-bottom: 1px solid #242b28;
  }
  .preset-menu-row:last-child {
    border-bottom: 0;
  }
  .preset-menu-row.selected {
    background: #1b2621;
  }
  .preset-name {
    color: #dedede;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.76rem;
  }
  .preset-action {
    min-width: 66px;
    background: #202422;
    color: #d4d4d4;
    border: 1px solid #3a4540;
    border-radius: 4px;
    padding: 6px 8px;
    font-size: 0.62rem;
    font-weight: 800;
    cursor: pointer;
  }
  .preset-action:hover:enabled {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .preset-action.primary {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .preset-action.primary:hover:enabled {
    background: #00ff9d;
    color: #111;
  }
  .preset-action.danger:hover:enabled {
    border-color: #ff5555;
    color: #ff5555;
  }
  .preset-action:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .empty-preset-list {
    margin: 0;
    padding: 14px 10px;
    color: #8f8f8f;
    font-size: 0.75rem;
  }
  .live-state.enabled {
    color: #00ff9d;
  }
  .lib-input {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 6px 8px;
    font-size: 0.8rem;
    outline: none;
  }
  .lib-input {
    flex: 1;
    min-width: 110px;
  }
  .lib-input:focus {
    border-color: #00ff9d;
  }
  .toolbar-divider {
    width: 1px;
    height: 18px;
    background: #333;
    margin: 0 2px;
  }
  .lib-btn {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 6px 8px;
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .lib-btn:hover:enabled {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .lib-btn.danger:hover:enabled {
    border-color: #ff5555;
    color: #ff5555;
  }
  .lib-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  @media (max-width: 900px) {
    .preset-row,
    .library-tools {
      flex-wrap: wrap;
    }
    .preset-menu-row {
      grid-template-columns: minmax(80px, 1fr) auto auto auto;
      gap: 4px;
    }
    .selected-preset {
      flex-basis: 100px;
    }
  }
</style>