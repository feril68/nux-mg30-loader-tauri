<script lang="ts">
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

  let jsonText = $state(JSON.stringify(defaultJson, null, 4))

  let warningState = $derived.by(() => {
    const source = jsonText.trim()
    if (!source) {
      return {
        message: 'JSON is empty. Paste or type a valid MG-30 config to enable loading.',
        level: 'error' as const
      }
    }
    try {
      const parsed = JSON.parse(source) as unknown
      const issues = getMG30ValidationIssues(parsed)
      if (issues.length > 0) {
        return {
          message: `JSON is valid, but MG-30 config has issues: ${formatValidationIssuesForDisplay(issues)}.`,
          level: 'warning' as const
        }
      }
    } catch {
      return {
        message: 'Invalid JSON format. Continue editing until this warning disappears.',
        level: 'error' as const
      }
    }
    return { message: null, level: null }
  })

  let canLoadToDevice = $derived(mg30Store.isConnected && !warningState.message)

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function handleLoadToDevice() {
    if (!canLoadToDevice) return
    try {
      const parsedConfig = JSON.parse(jsonText) as MG30FullConfig
      mg30Store.appState = 'loading'
      const resetOk = await mg30Store.resetAllBypass()
      if (!resetOk) {
        await mg30Store.loadConfig(parsedConfig)
      } else {
        await wait(600)
        mg30Store.status = MG30_MESSAGES.sendingToDevice
        await mg30Store.loadConfig(parsedConfig)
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
    const pastedText = event.clipboardData?.getData('text')
    if (pastedText) {
      const formatted = formatPastedJsonIf(pastedText, isMG30FullConfigLike)
      if (formatted) {
        jsonText = formatted
        event.preventDefault()
        return
      }
    }
    setTimeout(tryFormatEditorJson, 0)
  }
</script>

<MG30PageLayout title="MG-30 : JSON LOADER">
  {#snippet content()}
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
</style>