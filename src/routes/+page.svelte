<script lang="ts">
  import { onMount } from 'svelte'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import { MG30_MESSAGES } from '$lib/mg30/constants'
  import type { MG30FullConfig } from '$lib/mg30/types/mg30'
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

  let savedPresets = $state<SavedPreset[]>([])
  let selectedPresetId = $state('')
  let presetNameInput = $state(mg30Store.activePresetName || 'starlift-clean')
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

  let jsonText = $state(resolveInitialJsonText())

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

  // Keep shared store & AI Refine base config synced whenever editor JSON is valid
  $effect(() => {
    if (warningState.parsedConfig) {
      mg30Store.setActivePreset(warningState.parsedConfig, presetNameInput)
    }
  })

  let canLoadToDevice = $derived(mg30Store.isConnected && !warningState.message)
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function handleLoadToDevice() {
    if (!canLoadToDevice || !warningState.parsedConfig) return
    try {
      const parsedConfig = warningState.parsedConfig
      mg30Store.appState = 'loading'
      const resetOk = await mg30Store.resetAllBypass()
      if (!resetOk) {
        await mg30Store.loadConfig(parsedConfig, presetNameInput)
      } else {
        await wait(600)
        mg30Store.status = MG30_MESSAGES.sendingToDevice
        await mg30Store.loadConfig(parsedConfig, presetNameInput)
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

  function tryFormatEditorJson() {
    const formatted = formatPastedJsonIf(jsonText, isMG30FullConfigLike)
    if (formatted) jsonText = formatted
  }

  function handleEditorKeydown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      tryFormatEditorJson()
    }
  }

  function handlePaste(event: ClipboardEvent) {
    const pastedText = event.clipboardData?.getData('text') ?? ''
    if (!pastedText) return

    // 1. Check for fenced ```json``` block (e.g., pasted from Gemini/ChatGPT web chat)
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
        jsonText = formatted
        saveGeneratedJsonOutput(formatted)

        const combinedNotes = [reasoning, extractedInfo].filter(Boolean).join('\n\n')
        if (combinedNotes) {
          saveAdditionalInfo(combinedNotes)
        }

        mg30Store.status = combinedNotes
          ? '✅ Extracted JSON & saved tone reasoning to AI Info'
          : '✅ Extracted and formatted JSON from chat reply'
      } catch {
        jsonText = rawJson
        mg30Store.status = '⚠ Extracted JSON block, check syntax warnings'
      }
      return
    }

    // 2. Otherwise format standard raw JSON pastes
    const formatted = formatPastedJsonIf(pastedText, isMG30FullConfigLike)
    if (formatted) {
      jsonText = formatted
      event.preventDefault()
      return
    }

    setTimeout(tryFormatEditorJson, 0)
  }

  function handleSelectPreset() {
    const found = savedPresets.find((p) => p.id === selectedPresetId)
    if (!found) return
    presetNameInput = found.name
    jsonText = JSON.stringify(found.config, null, 4)
    mg30Store.setActivePreset(found.config, found.name)
    mg30Store.status = `Loaded "${found.name}" into editor`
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
      jsonText = JSON.stringify(config, null, 4)
      savedPresets = savePresetToLibrary(name, config)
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
      <select bind:value={selectedPresetId} onchange={handleSelectPreset} class="lib-select">
        <option value="">-- Saved Presets ({savedPresets.length}) --</option>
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
      <input
        bind:this={fileInputRef}
        type="file"
        accept=".json,application/json"
        style="display: none"
        onchange={handleImportFile}
      />
    </div>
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
        <div class="editor-hint">Format: Ctrl/Cmd + Shift + F</div>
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
    padding: 15px;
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
  .library-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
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
    width: 210px;
  }
  .lib-input {
    flex: 1;
  }
  .lib-select:focus,
  .lib-input:focus {
    border-color: #00ff9d;
  }
  .lib-btn {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 6px 10px;
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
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