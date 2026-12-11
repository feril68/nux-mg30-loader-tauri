<script lang="ts">
  import { onMount } from 'svelte'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import { MG30_MESSAGES, MODEL_BASE_DICT, KNOB_SCALE } from '$lib/mg30/constants'
  import type { EffectBlock, MG30BlockConfig, MG30FullConfig } from '$lib/mg30/types/mg30'
  import { formatPastedJsonIf } from '$lib/json/paste'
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

  const DEFAULT_CHAIN: EffectBlock[] = [
    'noiseGate',
    'compressor',
    'efx',
    'amp',
    'ir',
    'eq',
    'mod',
    'delay',
    'reverb'
  ]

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

  const SWAPPABLE_BLOCKS: EffectBlock[] = ['compressor', 'efx', 'mod']

  const IR_MIC_TYPES = Object.keys(MODEL_BASE_DICT.ir.irMicType)
  const IR_MIC_POSITIONS = Object.keys(MODEL_BASE_DICT.ir.irMicPosition)

  let savedPresets = $state<SavedPreset[]>([])
  let selectedPresetId = $state('')
  let presetNameInput = $state(mg30Store.activePresetName || 'starlift-clean')
  let selectedBlock = $state<EffectBlock | null>(null)
  let draggedBlock = $state<EffectBlock | null>(null)
  let dragOverBlock = $state<EffectBlock | null>(null)
  let isDraggingActive = $state(false)
  let pointerStartX = 0
  let pointerStartY = 0
  let fileInputRef: HTMLInputElement | null = null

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
        delete parsed.additionalInfo
        delete parsed.presetName
        if (isMG30FullConfigLike(parsed)) {
          return JSON.stringify(parsed, null, 4)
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

  const MAX_HISTORY = 50

  function setJsonWithHistory(nextJson: string) {
    if (nextJson === jsonText) return
    undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), jsonText]
    redoStack = []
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
      undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), lastCommittedJson]
      redoStack = []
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

  onMount(() => {
    savedPresets = loadSavedPresets()
  })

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
    if (warningState.parsedConfig) {
      mg30Store.setActivePreset(warningState.parsedConfig, presetNameInput)
    }
  })

  let chainBlocks = $derived<EffectBlock[]>(
    warningState.parsedConfig?.chainOrder?.length
      ? warningState.parsedConfig.chainOrder
      : DEFAULT_CHAIN
  )

  let isModifiedFromBaseline = $derived(jsonText !== baselineJson)

  function getSourceBlockFor(block: EffectBlock, blockCfg?: MG30BlockConfig): EffectBlock {
    if (blockCfg?.isSwap) {
      if (block === 'compressor') return 'efx'
      if (block === 'efx') return 'mod'
      if (block === 'mod') return 'efx'
    }
    return block
  }

  function isSwappableBlock(block: EffectBlock): boolean {
    return SWAPPABLE_BLOCKS.includes(block)
  }

  function getSwapTargetBlock(block: EffectBlock): EffectBlock | null {
    if (block === 'compressor') return 'efx'
    if (block === 'efx') return 'mod'
    if (block === 'mod') return 'efx'
    return null
  }

  function hasNonDefaultChainOrder(chainOrder?: EffectBlock[]): boolean {
    if (!chainOrder || chainOrder.length !== DEFAULT_CHAIN.length) return false
    return chainOrder.some((b, idx) => b !== DEFAULT_CHAIN[idx])
  }

  function getAvailableModels(block: EffectBlock, blockCfg?: MG30BlockConfig): string[] {
    if (block === 'ir') {
      return Object.keys(MODEL_BASE_DICT.ir.irCabinet)
    }
    const sourceBlock = getSourceBlockFor(block, blockCfg)
    const dict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>
    return Object.keys(dict || {})
  }

  function selectedIrHasMic(cabinetName?: string): boolean {
    if (!cabinetName) return false
    return Boolean(
      (MODEL_BASE_DICT.ir.irCabinet as Record<string, { hasMic?: boolean }>)[cabinetName]?.hasMic
    )
  }

  function getBlockSummary(block: EffectBlock): { model: string; active: boolean; swapped: boolean } {
    const cfg = warningState.parsedConfig?.[block]
    if (!cfg) return { model: 'OFF', active: false, swapped: false }
    if (block === 'ir') {
      return {
        model: cfg.cabinetName || 'OFF',
        active: Boolean(cfg.cabinetName),
        swapped: false
      }
    }
    return {
      model: cfg.name || 'OFF',
      active: Boolean(cfg.name),
      swapped: Boolean(cfg.isSwap)
    }
  }

  function parseKnobScale(paramName: string): { min: number; max: number; step: number } {
    const rawScale = (KNOB_SCALE as Record<string, string>)[paramName] ?? '0-100'
    const match = rawScale.match(/^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/)
    if (!match) return { min: 0, max: 100, step: 1 }
    const min = Number(match[1])
    const max = Number(match[2])
    const span = max - min
    const step = span <= 1 ? 1 : span >= 2000 ? 10 : 1
    return { min, max, step }
  }

  function getActiveParamsForBlock(block: EffectBlock): {
    modelKey: string
    sourceBlock: EffectBlock
    params: Array<{ key: string; value: number; min: number; max: number; step: number }>
  } {
    const cfg = warningState.parsedConfig?.[block]
    if (!cfg) return { modelKey: '', sourceBlock: block, params: [] }

    if (block === 'ir') {
      const cabKey = cfg.cabinetName || ''
      if (!cabKey) return { modelKey: '', sourceBlock: 'ir', params: [] }
      const paramKeys = ['levelIr', 'lowCut', 'highCut']
      const currentParams = cfg.cabinetParameter ?? {}
      return {
        modelKey: cabKey,
        sourceBlock: 'ir',
        params: paramKeys.map((key) => {
          const { min, max, step } = parseKnobScale(key)
          const fallbackVal = key === 'levelIr' ? 0 : key === 'lowCut' ? 20 : 20000
          const value = typeof currentParams[key] === 'number' ? currentParams[key] : fallbackVal
          return { key, value, min, max, step }
        })
      }
    }

    const modelKey = cfg.name || ''
    const sourceBlock = getSourceBlockFor(block, cfg)
    if (!modelKey) return { modelKey: '', sourceBlock, params: [] }

    const modelDict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>
    const paramKeys = (modelDict?.[modelKey] ?? []).filter((p) => p !== 'unknown')
    const currentParams = cfg.parameter ?? {}

    return {
      modelKey,
      sourceBlock,
      params: paramKeys.map((key) => {
        const { min, max, step } = parseKnobScale(key)
        const defaultMid = min < 0 ? 0 : Math.round((min + max) / 2)
        const value = typeof currentParams[key] === 'number' ? currentParams[key] : defaultMid
        return { key, value, min, max, step }
      })
    }
  }

  function updateConfigAndSyncJson(mutator: (draft: MG30FullConfig) => void) {
    if (!warningState.parsedConfig) return
    const draft = structuredClone(warningState.parsedConfig)
    mutator(draft)
    setJsonWithHistory(JSON.stringify(draft, null, 4))
  }

  function handleSwapToggle(block: EffectBlock, nextSwap: boolean) {
    if (!warningState.parsedConfig || !isSwappableBlock(block)) return
    const targetBlock = getSwapTargetBlock(block)

    updateConfigAndSyncJson((draft) => {
      draft[block] = { isSwap: nextSwap }

      if (nextSwap && targetBlock) {
        draft[targetBlock] = isSwappableBlock(targetBlock) ? { isSwap: false } : {}
      }

      const anySwapEnabled = SWAPPABLE_BLOCKS.some((b) => Boolean(draft[b]?.isSwap))
      draft.reorderMode =
        anySwapEnabled || hasNonDefaultChainOrder(draft.chainOrder) ? 'stable' : 'fast'
    })
  }

  function handlePillPointerDown(event: PointerEvent, block: EffectBlock) {
    if (event.button !== 0 || !warningState.parsedConfig) return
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
        selectedBlock = selectedBlock === block ? null : block
        return
      }

      if (!sourceBlock || !targetBlock || sourceBlock === targetBlock || !warningState.parsedConfig) {
        return
      }

      updateConfigAndSyncJson((draft) => {
        const currentOrder = draft.chainOrder?.length ? [...draft.chainOrder] : [...DEFAULT_CHAIN]
        const fromIndex = currentOrder.indexOf(sourceBlock)
        const toIndex = currentOrder.indexOf(targetBlock)
        if (fromIndex === -1 || toIndex === -1) return

        currentOrder.splice(fromIndex, 1)
        currentOrder.splice(toIndex, 0, sourceBlock)
        draft.chainOrder = currentOrder

        const anySwapEnabled = SWAPPABLE_BLOCKS.some((b) => Boolean(draft[b]?.isSwap))
        draft.reorderMode =
          anySwapEnabled || hasNonDefaultChainOrder(currentOrder) ? 'stable' : 'fast'
      })
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }

  function handleModelChange(block: EffectBlock, newModel: string) {
    if (!warningState.parsedConfig) return
    const currentBlockCfg = warningState.parsedConfig[block]
    const sourceBlock = getSourceBlockFor(block, currentBlockCfg)

    if (block === 'ir') {
      const hasMic = selectedIrHasMic(newModel)
      const nextMicType = currentBlockCfg?.micConfig?.irMicType || 's57'
      const nextMicPos = currentBlockCfg?.micConfig?.irMicPosition || 'center'

      updateConfigAndSyncJson((draft) => {
        if (!newModel) {
          draft.ir = {}
          return
        }
        draft.ir = {
          cabinetName: newModel,
          cabinetParameter: draft.ir?.cabinetParameter ?? { levelIr: 0, lowCut: 50, highCut: 8000 },
          micConfig: hasMic
            ? {
                irMicType: nextMicType,
                irMicPosition: nextMicPos
              }
            : {}
        }
      })

      if (newModel) {
        mg30Store.setBlockModel('ir', newModel, 'ir')
        if (hasMic) {
          mg30Store.setBlockParam('ir', newModel, 'irMicType', nextMicType, 'ir')
          mg30Store.setBlockParam('ir', newModel, 'irMicPosition', nextMicPos, 'ir')
        }
      }
      return
    }

    updateConfigAndSyncJson((draft) => {
      const existing = draft[block] ?? {}
      const swappable = isSwappableBlock(block)
      if (!newModel) {
        draft[block] = swappable ? { isSwap: Boolean(existing.isSwap) } : {}
        return
      }
      const modelDict = MODEL_BASE_DICT[sourceBlock] as Record<string, string[]>
      const keys = (modelDict?.[newModel] ?? []).filter((p) => p !== 'unknown')
      const nextParams: Record<string, number> = {}
      for (const k of keys) {
        const { min, max } = parseKnobScale(k)
        nextParams[k] = min < 0 ? 0 : Math.round((min + max) / 2)
      }
      draft[block] = {
        ...(swappable ? { isSwap: Boolean(existing.isSwap) } : {}),
        name: newModel,
        parameter: nextParams
      }
    })

    if (newModel) {
      mg30Store.setBlockModel(block, newModel, sourceBlock)
    }
  }

  function handleIrMicChange(field: 'irMicType' | 'irMicPosition', value: string) {
    const cabModel = warningState.parsedConfig?.ir?.cabinetName || ''
    if (!cabModel || !selectedIrHasMic(cabModel)) return

    updateConfigAndSyncJson((draft) => {
      draft.ir = draft.ir ?? { cabinetName: cabModel }
      draft.ir.micConfig = {
        irMicType: draft.ir.micConfig?.irMicType || 's57',
        irMicPosition: draft.ir.micConfig?.irMicPosition || 'center',
        [field]: value
      }
    })

    mg30Store.setBlockParam('ir', cabModel, field, value, 'ir')
  }

  function handleSliderInput(block: EffectBlock, paramKey: string, rawValue: number) {
    if (!warningState.parsedConfig) return
    const currentBlockCfg = warningState.parsedConfig[block]
    const sourceBlock = getSourceBlockFor(block, currentBlockCfg)

    if (block === 'ir') {
      const cabModel = currentBlockCfg?.cabinetName || ''
      if (!cabModel) return
      updateConfigAndSyncJson((draft) => {
        draft.ir = draft.ir ?? { cabinetName: cabModel }
        draft.ir.cabinetParameter = {
          ...(draft.ir.cabinetParameter ?? {}),
          [paramKey]: rawValue
        }
      })
      mg30Store.setBlockParam('ir', cabModel, paramKey, rawValue, 'ir')
      return
    }

    const modelName = currentBlockCfg?.name || ''
    if (!modelName) return

    updateConfigAndSyncJson((draft) => {
      draft[block] = draft[block] ?? { name: modelName }
      draft[block]!.parameter = {
        ...(draft[block]!.parameter ?? {}),
        [paramKey]: rawValue
      }
    })

    mg30Store.setBlockParam(block, modelName, paramKey, rawValue, sourceBlock)
  }

  let canLoadToDevice = $derived(mg30Store.isConnected && !warningState.message)
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function loadConfigToDevice(parsedConfig: MG30FullConfig, presetName: string) {
    if (!mg30Store.isConnected) return
    try {
      mg30Store.appState = 'loading'
      const resetOk = await mg30Store.resetAllBypass()
      if (!resetOk) {
        await mg30Store.loadConfig(parsedConfig, presetName)
      } else {
        await wait(600)
        mg30Store.status = MG30_MESSAGES.sendingToDevice
        await mg30Store.loadConfig(parsedConfig, presetName)
      }
      mg30Store.status = MG30_MESSAGES.loadSuccess
      await wait(1500)
      mg30Store.appState = 'ready'
      mg30Store.status = MG30_MESSAGES.connected
    } catch (err) {
      mg30Store.appState = 'ready'
      mg30Store.status = `${MG30_MESSAGES.jsonLoadError}: ${err instanceof Error ? err.message : String(err)}`
    }
  }

  async function handleLoadToDevice() {
    if (!canLoadToDevice || !warningState.parsedConfig) return
    await loadConfigToDevice(warningState.parsedConfig, presetNameInput)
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

    const jsonFenceMatch = pastedText.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (jsonFenceMatch) {
      event.preventDefault()
      const rawJson = jsonFenceMatch[1].trim()
      const reasoning = pastedText.replace(jsonFenceMatch[0], '').trim()
      try {
        const parsedObj = JSON.parse(rawJson) as Record<string, unknown>
        if (typeof parsedObj.presetName === 'string' && parsedObj.presetName.trim()) {
          presetNameInput = parsedObj.presetName.trim()
        }
        const extractedInfo =
          typeof parsedObj.additionalInfo === 'string' ? parsedObj.additionalInfo.trim() : ''
        delete parsedObj.additionalInfo
        delete parsedObj.presetName

        const formatted = JSON.stringify(parsedObj, null, 4)
        selectedPresetId = ''
        setNewPresetBaseline(formatted)
        saveGeneratedJsonOutput(formatted)

        const combinedNotes = [reasoning, extractedInfo].filter(Boolean).join('\n\n')
        if (combinedNotes) {
          saveAdditionalInfo(combinedNotes)
        }

        mg30Store.status = combinedNotes
          ? '✅ Extracted JSON & saved tone reasoning to AI Info'
          : '✅ Extracted and formatted JSON from chat reply'
      } catch {
        setJsonWithHistory(rawJson)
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

  async function handleSelectPreset() {
    let config: MG30FullConfig;
    let name: string;

    if (!selectedPresetId) {
      config = defaultJson;
      name = 'starlift-clean';

      presetNameInput = name;
      setNewPresetBaseline(JSON.stringify(config, null, 4));
    } else {
      const found = savedPresets.find((p) => p.id === selectedPresetId);
      if (!found) return;

      config = found.config;
      name = found.name;

      presetNameInput = name;
      setNewPresetBaseline(JSON.stringify(config, null, 4));
    }

    // Update editor and active preset
    mg30Store.setActivePreset(config, name);

    // Automatically load to MG-30 if connected
    if (mg30Store.isConnected) {
      await loadConfigToDevice(config, name);
    } else {
      mg30Store.status = `Loaded "${name}" into editor. Connect MG-30 to load to device.`;
    }
  }

  function handleSaveCurrentPreset() {
    if (warningState.message || !warningState.parsedConfig) {
      mg30Store.status = '⛔ Fix JSON errors before saving preset'
      return
    }
    savedPresets = savePresetToLibrary(presetNameInput, warningState.parsedConfig)
    const saved = savedPresets.find(
      (p) => p.name.toLowerCase() === presetNameInput.trim().toLowerCase()
    )
    if (saved) selectedPresetId = saved.id
    setNewPresetBaseline(JSON.stringify(warningState.parsedConfig, null, 4))
    mg30Store.setActivePreset(warningState.parsedConfig, presetNameInput)
    mg30Store.status = `✅ Saved "${presetNameInput.trim()}"`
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

  async function handleImportFile(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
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
    } finally {
      input.value = ''
    }
  }
</script>

<MG30PageLayout title="MG-30 : JSON LOADER">
  {#snippet content()}
    <div class="library-bar">
      <select
        bind:value={selectedPresetId}
        onchange={handleSelectPreset}
        class="lib-select"
        disabled={mg30Store.appState === 'loading'}
      >
        <option value="">-- Default ({savedPresets.length} saved) --</option>
        {#each savedPresets as preset (preset.id)}
          <option value={preset.id}>{preset.name}</option>
        {/each}
      </select>
      <input
        bind:value={presetNameInput}
        type="text"
        placeholder="Preset name..."
        class="lib-input"
      />
      <button type="button" class="lib-btn" disabled={!!warningState.message} onclick={handleSaveCurrentPreset}>
        SAVE
      </button>
      <button type="button" class="lib-btn danger" disabled={!selectedPresetId} onclick={handleDeleteSelectedPreset}>
        DEL
      </button>
      <button type="button" class="lib-btn" onclick={() => fileInputRef?.click()}>
        IMPORT
      </button>
      <button type="button" class="lib-btn" disabled={!!warningState.message} onclick={handleExportJson}>
        EXPORT
      </button>
      <span class="toolbar-divider"></span>
      <button
        type="button"
        class="lib-btn"
        disabled={undoStack.length === 0}
        onclick={handleUndo}
        title="Undo (Ctrl/Cmd + Z)"
      >
        UNDO
      </button>
      <button
        type="button"
        class="lib-btn"
        disabled={redoStack.length === 0}
        onclick={handleRedo}
        title="Redo (Ctrl/Cmd + Y)"
      >
        REDO
      </button>
      <button
        type="button"
        class="lib-btn danger"
        disabled={!isModifiedFromBaseline && undoStack.length === 0 && redoStack.length === 0}
        onclick={handleResetToPresetBaseline}
        title="Revert changes back to the loaded preset's initial state"
      >
        RESET
      </button>
      <input
        bind:this={fileInputRef}
        type="file"
        accept=".json,application/json"
        style="display: none"
        onchange={handleImportFile}
      />
    </div>

    <!-- 9-Block Signal Chain Strip (Click to tweak, Drag to reorder) -->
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
          disabled={!warningState.parsedConfig}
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

    <!-- Live CC Parameter Slider Drawer -->
    {#if selectedBlock && warningState.parsedConfig}
      {@const blockCfg = warningState.parsedConfig[selectedBlock]}
      {@const models = getAvailableModels(selectedBlock, blockCfg)}
      {@const currentModel = selectedBlock === 'ir' ? (blockCfg?.cabinetName || '') : (blockCfg?.name || '')}
      {@const paramData = getActiveParamsForBlock(selectedBlock)}

      <div class="knob-drawer">
        <div class="drawer-header">
          <div class="drawer-title-group">
            <span class="drawer-block">{BLOCK_LABELS[selectedBlock]}</span>
            <select
              class="drawer-model-select"
              value={currentModel}
              onchange={(e) => handleModelChange(selectedBlock!, (e.target as HTMLSelectElement).value)}
            >
              <option value="">-- BYPASSED (OFF) --</option>
              {#each models as m (m)}
                <option value={m}>{m}</option>
              {/each}
            </select>

            {#if isSwappableBlock(selectedBlock)}
              {@const swapTarget = getSwapTargetBlock(selectedBlock)}
              <label
                class="swap-toggle"
                title={`Borrow models from ${swapTarget ? BLOCK_LABELS[swapTarget] : ''}`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(blockCfg?.isSwap)}
                  onchange={(e) =>
                    handleSwapToggle(selectedBlock!, (e.target as HTMLInputElement).checked)}
                />
                <span>SWAP {swapTarget ? `(${BLOCK_LABELS[swapTarget]})` : ''}</span>
              </label>
            {/if}

            {#if selectedBlock === 'ir' && selectedIrHasMic(currentModel)}
              <select
                class="drawer-model-select"
                aria-label="IR Mic Type"
                value={blockCfg?.micConfig?.irMicType || 's57'}
                onchange={(e) =>
                  handleIrMicChange('irMicType', (e.target as HTMLSelectElement).value)}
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
                  handleIrMicChange('irMicPosition', (e.target as HTMLSelectElement).value)}
              >
                {#each IR_MIC_POSITIONS as pos (pos)}
                  <option value={pos}>{pos}</option>
                {/each}
              </select>
            {/if}

            <span class="live-badge" class:online={mg30Store.isConnected}>
              {mg30Store.isConnected ? '● LIVE CC' : '○ OFFLINE'}
            </span>
          </div>
          <button type="button" class="drawer-close" onclick={() => (selectedBlock = null)}>
            ✕
          </button>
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
                    handleSliderInput(
                      selectedBlock!,
                      param.key,
                      Number((e.target as HTMLInputElement).value)
                    )}
                />
              </label>
            {/each}
          </div>
        {:else}
          <div class="drawer-empty">Block bypassed or has no adjustable knobs.</div>
        {/if}
      </div>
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

  /* Signal Chain Strip */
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

  /* Live Knob Drawer */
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

  /* JSON Editor */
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