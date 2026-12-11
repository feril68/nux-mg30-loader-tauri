<script lang="ts">
  import { onMount } from 'svelte'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import PresetLibraryBar from '$lib/components/PresetLibraryBar.svelte'
  import SignalChainStrip from '$lib/components/SignalChainStrip.svelte'
  import BlockEditorDrawer from '$lib/components/BlockEditorDrawer.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import type { EffectBlock, MG30FullConfig } from '$lib/mg30/types/mg30'
  import { getBlockModelName, irCabinetHasMic } from '$lib/mg30/blockHelpers'
  import {
    applyBlockModelChangeToConfig,
    applyBlockParamChangeToConfig,
    applyChainReorderToConfig,
    applyIrMicChangeToConfig,
    applySwapToggleToConfig,
    DEFAULT_MG30_CHAIN
  } from '$lib/mg30/configMutations'
  import { getModelSourceBlock } from '$lib/mg30/swap'
  import {
    extractJsonAndNotesFromPaste,
    formatPastedJsonIf,
    stripPresetMetadata
  } from '$lib/json/paste'
  import {
    formatValidationIssuesForDisplay,
    getMG30ValidationIssues,
    isMG30FullConfigLike
  } from '$lib/mg30/mg30JsonValidation'
  import {
    type SavedPreset,
    loadSavedPresets,
    savePresetToLibrary,
    deletePresetFromLibrary,
    exportPresetAsJsonFile,
    parseImportedPresetFile
  } from '$lib/mg30/presetLibrary'
  import {
    loadGeneratedJsonOutput,
    saveAdditionalInfo,
    saveGeneratedJsonOutput
  } from '$lib/ai/storage'

  const DEFAULT_PRESET_NAME = 'starlift-clean'
  const MAX_HISTORY = 50

  const defaultJson: MG30FullConfig = {
    reorderMode: 'fast',
    chainOrder: ['noiseGate', 'compressor', 'efx', 'amp', 'ir', 'eq', 'mod', 'delay', 'reverb'],
    wah: {},
    compressor: {
      isSwap: false,
      name: 'studioComp',
      parameter: { threshold: 42, ratio: 65, gain: 65, release: 40 }
    },
    efx: { isSwap: false },
    amp: {
      name: 'starlift',
      parameter: { bass: 50, middle: 65, mFreq: 65, treble: 72, contour: 35, volume: 75, level: 65 }
    },
    eq: {
      name: '6BandEq',
      parameter: { '100': 0, '220': 1, '500': 3, '1200': 5, '2600': 5, '6400': 3, levelEq: 0 }
    },
    noiseGate: {
      name: 'noiseGate',
      parameter: { sens: 30, decay: 40 }
    },
    mod: {
      isSwap: false,
      name: 'stChorus',
      parameter: { inten: 20, width: 60, rate: 30, subD: 40 }
    },
    delay: {},
    reverb: {
      name: 'room',
      parameter: { decay: 12, tone: 55, level: 8 }
    },
    ir: {
      cabinetName: 'ampSv410',
      cabinetParameter: { levelIr: 0, lowCut: 50, highCut: 8000 },
      micConfig: {}
    }
  }

  function resolveInitialJsonText(): string {
    if (mg30Store.activeConfig) {
      return JSON.stringify(mg30Store.activeConfig, null, 4)
    }
    const stored = loadGeneratedJsonOutput().trim()
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as Record<string, unknown>
        const { cleaned } = stripPresetMetadata(parsed)
        if (isMG30FullConfigLike(cleaned)) {
          return JSON.stringify(cleaned, null, 4)
        }
      } catch {
        // Fall back to defaultJson
      }
    }
    return JSON.stringify(defaultJson, null, 4)
  }

  const initialJson = resolveInitialJsonText()
  let jsonText = $state(initialJson)
  let baselineJson = $state(initialJson)
  let undoStack = $state<string[]>([])
  let redoStack = $state<string[]>([])
  let lastCommittedJson = initialJson

  let savedPresets = $state<SavedPreset[]>([])
  let selectedPresetId = $state('')
  let presetNameInput = $state(mg30Store.activePresetName || DEFAULT_PRESET_NAME)
  let selectedBlock = $state<EffectBlock | null>(null)

  onMount(() => {
    savedPresets = loadSavedPresets()
  })

  function pushUndoSnapshot(snapshot: string) {
    undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), snapshot]
    redoStack = []
  }

  function setJsonWithHistory(nextJson: string) {
    if (nextJson === jsonText) return
    pushUndoSnapshot(jsonText)
    jsonText = nextJson
    lastCommittedJson = nextJson
  }

  function setNewPresetBaseline(nextJson: string) {
    baselineJson = nextJson
    undoStack = []
    redoStack = []
    jsonText = nextJson
    lastCommittedJson = nextJson
  }

  function commitManualTextareaSnapshot() {
    if (jsonText !== lastCommittedJson) {
      pushUndoSnapshot(lastCommittedJson)
      lastCommittedJson = jsonText
    }
  }

  function handleUndo() {
    if (undoStack.length === 0) return
    const previous = undoStack[undoStack.length - 1]
    undoStack = undoStack.slice(0, -1)
    redoStack = [...redoStack, jsonText]
    jsonText = previous
    lastCommittedJson = previous
  }

  function handleRedo() {
    if (redoStack.length === 0) return
    const next = redoStack[redoStack.length - 1]
    redoStack = redoStack.slice(0, -1)
    undoStack = [...undoStack, jsonText]
    jsonText = next
    lastCommittedJson = next
  }

  function handleResetToPresetBaseline() {
    jsonText = baselineJson
    lastCommittedJson = baselineJson
    undoStack = []
    redoStack = []
    const label = presetNameInput.trim() || 'current preset'
    mg30Store.status = `↺ Reset "${label}" to its saved state`
  }

  let warningState = $derived.by(() => {
    const source = jsonText.trim()
    if (!source) {
      return {
        message: 'JSON is empty. Paste or type a valid MG-30 config to enable loading.',
        level: 'error' as const,
        parsedConfig: null as MG30FullConfig | null
      }
    }
    try {
      const parsed = JSON.parse(source) as unknown
      const issues = getMG30ValidationIssues(parsed)
      if (issues.length > 0) {
        return {
          message: `JSON is valid, but MG-30 config has issues: ${formatValidationIssuesForDisplay(issues)}.`,
          level: 'warning' as const,
          parsedConfig: null as MG30FullConfig | null
        }
      }
      return {
        message: null,
        level: null,
        parsedConfig: parsed as MG30FullConfig
      }
    } catch {
      return {
        message: 'Invalid JSON format. Continue editing until this warning disappears.',
        level: 'error' as const,
        parsedConfig: null as MG30FullConfig | null
      }
    }
  })

  $effect(() => {
    const cfg = warningState.parsedConfig
    if (cfg) {
      mg30Store.setActivePreset(cfg, presetNameInput)
    }
  })

  let chainBlocks = $derived<EffectBlock[]>(
    warningState.parsedConfig?.chainOrder?.length
      ? warningState.parsedConfig.chainOrder
      : DEFAULT_MG30_CHAIN
  )

  let isModifiedFromBaseline = $derived(jsonText !== baselineJson)
  let canLoadToDevice = $derived(mg30Store.isConnected && !warningState.message)

  function commitConfigUpdate(nextConfig: MG30FullConfig | null) {
    if (!nextConfig) return
    setJsonWithHistory(JSON.stringify(nextConfig, null, 4))
  }

  function handleReorder(sourceBlock: EffectBlock, targetBlock: EffectBlock) {
    if (!warningState.parsedConfig) return
    commitConfigUpdate(applyChainReorderToConfig(warningState.parsedConfig, sourceBlock, targetBlock))
  }

  function handleSwapToggle(block: EffectBlock, nextSwap: boolean) {
    if (!warningState.parsedConfig) return
    commitConfigUpdate(applySwapToggleToConfig(warningState.parsedConfig, block, nextSwap))
  }

  function handleModelChange(block: EffectBlock, newModel: string) {
    if (!warningState.parsedConfig) return
    const currentBlockCfg = warningState.parsedConfig[block]
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg)
    const nextConfig = applyBlockModelChangeToConfig(
      warningState.parsedConfig,
      block,
      newModel,
      sourceBlock
    )
    commitConfigUpdate(nextConfig)

    if (block === 'ir') {
      const hasMic = irCabinetHasMic(newModel)
      const nextMicType = currentBlockCfg?.micConfig?.irMicType || 's57'
      const nextMicPos = currentBlockCfg?.micConfig?.irMicPosition || 'center'
      if (newModel) {
        mg30Store.setBlockModel('ir', newModel, 'ir')
        if (hasMic) {
          mg30Store.setBlockParam('ir', newModel, 'irMicType', nextMicType, 'ir')
          mg30Store.setBlockParam('ir', newModel, 'irMicPosition', nextMicPos, 'ir')
        }
      }
      return
    }

    if (newModel) {
      mg30Store.setBlockModel(block, newModel, sourceBlock)
    }
  }

  function handleIrMicChange(field: 'irMicType' | 'irMicPosition', value: string) {
    if (!warningState.parsedConfig) return
    const cabModel = getBlockModelName('ir', warningState.parsedConfig.ir)
    const nextConfig = applyIrMicChangeToConfig(warningState.parsedConfig, field, value)
    if (!nextConfig || !cabModel) return

    commitConfigUpdate(nextConfig)
    mg30Store.setBlockParam('ir', cabModel, field, value, 'ir')
  }

  function handleSliderInput(block: EffectBlock, paramKey: string, rawValue: number) {
    if (!warningState.parsedConfig) return
    const currentBlockCfg = warningState.parsedConfig[block]
    const sourceBlock = getModelSourceBlock(block, currentBlockCfg)
    const nextConfig = applyBlockParamChangeToConfig(
      warningState.parsedConfig,
      block,
      paramKey,
      rawValue
    )
    if (!nextConfig) return

    commitConfigUpdate(nextConfig)

    if (block === 'ir') {
      const cabModel = getBlockModelName('ir', currentBlockCfg)
      if (cabModel) {
        mg30Store.setBlockParam('ir', cabModel, paramKey, rawValue, 'ir')
      }
      return
    }

    const modelName = getBlockModelName(block, currentBlockCfg)
    if (modelName) {
      mg30Store.setBlockParam(block, modelName, paramKey, rawValue, sourceBlock)
    }
  }

  async function handleLoadToDevice() {
    if (!canLoadToDevice || !warningState.parsedConfig) return
    await mg30Store.loadPresetToDevice(warningState.parsedConfig, presetNameInput, {
      completionDelayMs: 1500
    })
  }

  function tryFormatEditorJson() {
    const formatted = formatPastedJsonIf(jsonText, isMG30FullConfigLike)
    if (formatted) {
      setJsonWithHistory(formatted)
    } else {
      commitManualTextareaSnapshot()
    }
  }

  function handleEditorKeydown(event: KeyboardEvent) {
    const isMod = event.ctrlKey || event.metaKey
    if (isMod && event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      tryFormatEditorJson()
    } else if (isMod && !event.shiftKey && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      handleUndo()
    } else if (
      (isMod && event.key.toLowerCase() === 'y') ||
      (isMod && event.shiftKey && event.key.toLowerCase() === 'z')
    ) {
      event.preventDefault()
      handleRedo()
    }
  }

  function handlePaste(event: ClipboardEvent) {
    const pastedText = event.clipboardData?.getData('text') ?? ''
    if (!pastedText) return

    const extracted = extractJsonAndNotesFromPaste(pastedText, isMG30FullConfigLike)
    if (extracted) {
      event.preventDefault()
      if (extracted.presetName) {
        presetNameInput = extracted.presetName
      }
      if (extracted.formattedJson) {
        selectedPresetId = ''
        setNewPresetBaseline(extracted.formattedJson)
        saveGeneratedJsonOutput(extracted.formattedJson)
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes)
        }
        mg30Store.status = extracted.notes
          ? '✅ Extracted JSON & saved tone reasoning to AI Info'
          : '✅ Extracted and formatted JSON from chat reply'
      } else {
        setJsonWithHistory(extracted.rawJson)
        if (extracted.notes) {
          saveAdditionalInfo(extracted.notes)
        }
        mg30Store.status = '⚠ Extracted JSON block, check syntax warnings'
      }
      return
    }

    const formatted = formatPastedJsonIf(pastedText, isMG30FullConfigLike)
    if (formatted) {
      selectedPresetId = ''
      setNewPresetBaseline(formatted)
      event.preventDefault()
      return
    }

    setTimeout(tryFormatEditorJson, 0)
  }

  async function handleSelectPreset(presetId: string) {
    let config: MG30FullConfig
    let name: string

    if (!presetId) {
      config = defaultJson
      name = DEFAULT_PRESET_NAME
    } else {
      const found = savedPresets.find((p) => p.id === presetId)
      if (!found) return
      config = found.config
      name = found.name
    }

    presetNameInput = name
    setNewPresetBaseline(JSON.stringify(config, null, 4))
    mg30Store.setActivePreset(config, name)

    if (mg30Store.isConnected) {
      await mg30Store.loadPresetToDevice(config, name, { completionDelayMs: 1500 })
    } else {
      mg30Store.status = `Loaded "${name}" into editor. Connect MG-30 to load to device.`
    }
  }

  function handleSaveCurrentPreset() {
    if (warningState.message || !warningState.parsedConfig) {
      mg30Store.status = '⛔ Fix JSON errors before saving preset'
      return
    }
    const trimmedName = presetNameInput.trim() || DEFAULT_PRESET_NAME
    presetNameInput = trimmedName
    savedPresets = savePresetToLibrary(trimmedName, warningState.parsedConfig)
    const saved = savedPresets.find((p) => p.name.toLowerCase() === trimmedName.toLowerCase())
    if (saved) selectedPresetId = saved.id
    setNewPresetBaseline(JSON.stringify(warningState.parsedConfig, null, 4))
    mg30Store.setActivePreset(warningState.parsedConfig, trimmedName)
    mg30Store.status = `✅ Saved "${trimmedName}"`
  }

  function handleDeleteSelectedPreset() {
    if (!selectedPresetId) return
    savedPresets = deletePresetFromLibrary(selectedPresetId)
    selectedPresetId = ''
    mg30Store.status = '🗑 Deleted preset from library'
  }

  async function handleExportJson() {
    if (warningState.message || !warningState.parsedConfig) return
    try {
      const savedPath = await exportPresetAsJsonFile(presetNameInput, warningState.parsedConfig)
      mg30Store.status = `✅ Exported to ${savedPath}`
    } catch (err) {
      mg30Store.status = `❌ Export failed: ${err instanceof Error ? err.message : String(err)}`
    }
  }

  async function handleImportFile(file: File) {
    try {
      const { name, config } = await parseImportedPresetFile(file)
      presetNameInput = name
      savedPresets = savePresetToLibrary(name, config)
      const imported = savedPresets.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())
      if (imported) selectedPresetId = imported.id
      setNewPresetBaseline(JSON.stringify(config, null, 4))
      mg30Store.setActivePreset(config, name)
      mg30Store.status = `✅ Imported "${name}"`
    } catch (err) {
      mg30Store.status = `❌ ${err instanceof Error ? err.message : String(err)}`
    }
  }
</script>

<MG30PageLayout title="MG-30 : JSON LOADER">
  {#snippet content()}
    <PresetLibraryBar
      {savedPresets}
      bind:selectedPresetId
      bind:presetNameInput
      disabledSelect={mg30Store.appState === 'loading'}
      disableSave={!!warningState.message}
      disableExport={!!warningState.message}
      canUndo={undoStack.length > 0}
      canRedo={redoStack.length > 0}
      canReset={isModifiedFromBaseline || undoStack.length > 0 || redoStack.length > 0}
      onSelectPreset={handleSelectPreset}
      onNameInput={(name) => (presetNameInput = name)}
      onSave={handleSaveCurrentPreset}
      onDelete={handleDeleteSelectedPreset}
      onImportFile={handleImportFile}
      onExport={handleExportJson}
      onUndo={handleUndo}
      onRedo={handleRedo}
      onReset={handleResetToPresetBaseline}
    />

    <SignalChainStrip
      {chainBlocks}
      parsedConfig={warningState.parsedConfig}
      {selectedBlock}
      onSelectBlock={(block) => (selectedBlock = block)}
      onReorder={handleReorder}
    />

    {#if selectedBlock && warningState.parsedConfig}
      <BlockEditorDrawer
        block={selectedBlock}
        config={warningState.parsedConfig}
        isConnected={mg30Store.isConnected}
        onClose={() => (selectedBlock = null)}
        onModelChange={handleModelChange}
        onSwapToggle={handleSwapToggle}
        onIrMicChange={handleIrMicChange}
        onSliderInput={handleSliderInput}
      />
    {/if}

    <div class="editor-container">
      <textarea
        bind:value={jsonText}
        spellcheck="false"
        class="json-area"
        onpaste={handlePaste}
        onblur={tryFormatEditorJson}
        onkeydown={handleEditorKeydown}
      ></textarea>
      <div class="editor-meta">
        <div
          class="editor-warning"
          class:is-visible={!!warningState.message}
          class:is-error={warningState.level === 'error'}
          class:is-warning={warningState.level === 'warning'}
        >
          {#if warningState.level === 'error'}⛔ {/if}
          {#if warningState.level === 'warning'}⚠ {/if}
          {warningState.message || '\u00A0'}
        </div>
        <div class="editor-hint">Click block: sliders · Drag: reorder · Undo/Redo: Ctrl+Z/Y · Format: Ctrl+Shift+F</div>
      </div>
    </div>
  {/snippet}
  {#snippet footer()}
    <MG30FooterActions
      loadLabel="LOAD TO DEVICE"
      disableReset={!mg30Store.isConnected || mg30Store.isResettingBypass}
      disableLoad={!canLoadToDevice}
      onReset={() => mg30Store.resetAllBypass()}
      onLoad={handleLoadToDevice}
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