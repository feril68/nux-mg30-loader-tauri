<script lang="ts">
  import type { SavedPreset } from '$lib/mg30/presetLibrary'

  interface Props {
    savedPresets: SavedPreset[]
    selectedPresetId: string
    presetNameInput: string
    disabledSelect?: boolean
    disableSave?: boolean
    disableExport?: boolean
    canUndo: boolean
    canRedo: boolean
    canReset: boolean
    onSelectPreset: (id: string) => void
    onNameInput: (name: string) => void
    onSave: () => void
    onDelete: () => void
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
    canUndo,
    canRedo,
    canReset,
    onSelectPreset,
    onNameInput,
    onSave,
    onDelete,
    onImportFile,
    onExport,
    onUndo,
    onRedo,
    onReset
  }: Props = $props()

  let fileInputRef: HTMLInputElement | null = null

  function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) {
      onImportFile(file)
    }
    input.value = ''
  }
</script>

<div class="library-bar">
  <select
    bind:value={selectedPresetId}
    onchange={() => onSelectPreset(selectedPresetId)}
    class="lib-select"
    disabled={disabledSelect}
  >
    <option value="">-- Default ({savedPresets.length} saved) --</option>
    {#each savedPresets as preset (preset.id)}
      <option value={preset.id}>{preset.name}</option>
    {/each}
  </select>

  <input
    bind:value={presetNameInput}
    oninput={(e) => onNameInput((e.target as HTMLInputElement).value)}
    type="text"
    placeholder="Preset name..."
    class="lib-input"
  />

  <button type="button" class="lib-btn" disabled={disableSave} onclick={onSave}>SAVE</button>
  <button type="button" class="lib-btn danger" disabled={!selectedPresetId} onclick={onDelete}>
    DEL
  </button>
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
    disabled={!canReset}
    onclick={onReset}
    title="Revert changes back to the loaded preset's initial state"
  >
    RESET
  </button>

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
    align-items: center;
    gap: 5px;
    margin-bottom: 8px;
  }
  .lib-select,
  .lib-input {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 6px 8px;
    font-size: 0.8rem;
    outline: none;
  }
  .lib-select {
    width: 195px;
  }
  .lib-input {
    flex: 1;
    min-width: 110px;
  }
  .lib-select:focus,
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
</style>