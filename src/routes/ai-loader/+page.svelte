<script lang="ts">
  import { onMount } from 'svelte'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import AISettingsPanel from '$lib/components/AISettingsPanel.svelte'
  import NewToneForm from '$lib/components/NewToneForm.svelte'
  import RefinePatchForm from '$lib/components/RefinePatchForm.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import {
    type SavedPreset,
    loadSavedPresets
  } from '$lib/mg30/presetLibrary'
  import { parseCleanMG30Config } from '$lib/mg30/mg30JsonValidation'
  import type { MG30FullConfig } from '$lib/mg30/types/mg30'
  import {
    type AIProvider,
    getDefaultAISettings,
    loadAISettings,
    loadGeneratedJsonOutput,
    saveGeneratedJsonOutput,
    saveAISettings
  } from '$lib/ai/storage'
  import {
    type LoaderMode,
    copyAiWebChatPrompt,
    runAiGenerateAndLoadWorkflow
  } from '$lib/ai/workflow'

  let mode = $state<LoaderMode>('create')

  let songName = $state('')
  let artistName = $state('')
  let instrumentName = $state('')
  let additionalInfo = $state('')

  let savedPresets = $state<SavedPreset[]>([])
  let selectedBasePresetId = $state('__last__')
  let baseConfigJson = $state('')
  let basePresetLabel = $state('Last Generated Patch')
  let refinementPrompt = $state('')
  let previousConfigBackup = $state<MG30FullConfig | null>(null)

  let provider = $state<AIProvider>('gemini')
  let geminiApiKey = $state('')
  let geminiModel = $state('gemini-2.5-flash')
  let ollamaModel = $state('mg30-ai')
  let settingsSavedMessage = $state('')
  let isSettingsOpen = $state(false)

  let isGeminiSelected = $derived(provider === 'gemini')
  let parsedBaseConfig = $derived(parseCleanMG30Config(baseConfigJson))

  let disableGenerate = $derived(
    mg30Store.appState === 'loading' ||
      (isGeminiSelected && !geminiApiKey.trim()) ||
      (mode === 'refine' && (!parsedBaseConfig || !refinementPrompt.trim()))
  )

  function currentWorkflowParams() {
    return {
      mode,
      settings: { provider, geminiApiKey, geminiModel, ollamaModel },
      createInput: { songName, artistName, instrumentName, additionalInfo },
      refineInput: { parsedBaseConfig, refinementPrompt, basePresetLabel }
    }
  }

  function syncBaseConfigFromStorage(force = false) {
    savedPresets = loadSavedPresets()
    if (!force && baseConfigJson.trim()) return

    if (mg30Store.activeConfig) {
      baseConfigJson = JSON.stringify(mg30Store.activeConfig, null, 2)
      selectedBasePresetId = '__last__'
      basePresetLabel = mg30Store.activePresetName || 'Active Editor Patch'
      return
    }

    const lastRaw = loadGeneratedJsonOutput().trim()
    if (lastRaw) {
      baseConfigJson = lastRaw
      selectedBasePresetId = '__last__'
      basePresetLabel = 'Last Generated Patch'
    } else if (savedPresets.length > 0) {
      selectedBasePresetId = savedPresets[0].id
      baseConfigJson = JSON.stringify(savedPresets[0].config, null, 2)
      basePresetLabel = savedPresets[0].name
    }
  }

  onMount(() => {
    const settings = loadAISettings()
    provider = settings.provider
    geminiApiKey = settings.geminiApiKey
    geminiModel = settings.geminiModel
    ollamaModel = settings.ollamaModel
    syncBaseConfigFromStorage(true)
  })

  function handleSelectBasePreset() {
    if (selectedBasePresetId === '__last__') {
      const lastRaw = loadGeneratedJsonOutput().trim()
      if (lastRaw) {
        baseConfigJson = lastRaw
        basePresetLabel = 'Last Generated Patch'
      } else if (mg30Store.activeConfig) {
        baseConfigJson = JSON.stringify(mg30Store.activeConfig, null, 2)
        basePresetLabel = mg30Store.activePresetName || 'Active Editor Patch'
      }
      return
    }

    const found = savedPresets.find((p) => p.id === selectedBasePresetId)
    if (found) {
      baseConfigJson = JSON.stringify(found.config, null, 2)
      basePresetLabel = found.name
    }
  }

  function applyQuickTweak(tweak: string) {
    refinementPrompt = refinementPrompt.trim()
      ? `${refinementPrompt.trim()}; ${tweak.toLowerCase()}`
      : tweak
  }

  function persistSettings() {
    const fallback = getDefaultAISettings()
    const saved = saveAISettings({
      provider,
      geminiApiKey: geminiApiKey.trim(),
      geminiModel: geminiModel.trim() || fallback.geminiModel,
      ollamaModel: ollamaModel.trim() || fallback.ollamaModel
    })
    provider = saved.provider
    geminiApiKey = saved.geminiApiKey
    geminiModel = saved.geminiModel
    ollamaModel = saved.ollamaModel
    settingsSavedMessage = 'Settings saved'
    mg30Store.status = '✅ AI settings saved'
  }

  async function handleGenerateAndLoad() {
    const params = currentWorkflowParams()
    if (params.settings.provider !== 'gemini' || params.settings.geminiApiKey.trim()) {
      if (
        !(params.mode === 'create' && (!params.createInput.songName.trim() || !params.createInput.instrumentName.trim())) &&
        !(params.mode === 'refine' && (!params.refineInput.parsedBaseConfig || !params.refineInput.refinementPrompt.trim()))
      ) {
        persistSettings()
      }
    }

    const result = await runAiGenerateAndLoadWorkflow(currentWorkflowParams())

    if (result.savedPresets) {
      savedPresets = result.savedPresets
    }
    if (result.previousConfigBackup !== undefined) {
      previousConfigBackup = result.previousConfigBackup
    }
    if (result.nextBaseConfigJson) {
      baseConfigJson = result.nextBaseConfigJson
    }
    if (result.nextBasePresetLabel) {
      basePresetLabel = result.nextBasePresetLabel
    }
    if (result.resetCreateForm) {
      songName = ''
      artistName = ''
      instrumentName = ''
      additionalInfo = ''
    }
    if (result.resetRefinePrompt) {
      refinementPrompt = ''
    }
  }

  async function handleRevertPrevious() {
    if (!previousConfigBackup) return
    const backup = previousConfigBackup
    baseConfigJson = JSON.stringify(backup, null, 2)
    saveGeneratedJsonOutput(baseConfigJson)
    previousConfigBackup = null

    if (mg30Store.isConnected) {
      const loaded = await mg30Store.loadPresetToDevice(backup, basePresetLabel, {
        postResetDelayMs: 0,
        completionDelayMs: 0,
        errorPrefix: '❌ Revert failed'
      })
      if (loaded) {
        mg30Store.status = '↩ Reverted to previous patch'
      }
    } else {
      mg30Store.status = '↩ Reverted editor to previous patch'
    }
  }

  async function handleCopyWebChatPrompt() {
    try {
      mg30Store.status = await copyAiWebChatPrompt(currentWorkflowParams())
    } catch (err) {
      mg30Store.status = `❌ ${err instanceof Error ? err.message : String(err)}`
    }
  }
</script>

<MG30PageLayout title="MG-30 : AI INTEGRATION LOADER">
  {#snippet content()}
    <div class="form-container">
      <div class="top-controls">
        <div class="mode-tabs" role="tablist">
          <button
            type="button"
            class="mode-tab"
            class:active={mode === 'create'}
            onclick={() => (mode = 'create')}
          >
            NEW TONE
          </button>
          <button
            type="button"
            class="mode-tab"
            class:active={mode === 'refine'}
            onclick={() => {
              mode = 'refine'
              syncBaseConfigFromStorage(false)
            }}
          >
            REFINE CURRENT PATCH
          </button>
        </div>

        {#if previousConfigBackup}
          <button type="button" class="revert-btn" onclick={handleRevertPrevious}>
            ↩ REVERT PREVIOUS
          </button>
        {/if}
      </div>

      <AISettingsPanel
        isOpen={isSettingsOpen}
        bind:provider
        bind:geminiApiKey
        bind:geminiModel
        bind:ollamaModel
        savedMessage={settingsSavedMessage}
        onToggle={() => (isSettingsOpen = !isSettingsOpen)}
        onSave={persistSettings}
      />

      {#if mode === 'create'}
        <NewToneForm
          bind:songName
          bind:artistName
          bind:instrumentName
          bind:additionalInfo
        />
      {:else}
        <RefinePatchForm
          {savedPresets}
          activePresetName={mg30Store.activePresetName}
          bind:selectedBasePresetId
          bind:refinementPrompt
          bind:baseConfigJson
          {parsedBaseConfig}
          onSelectBasePreset={handleSelectBasePreset}
          onApplyQuickTweak={applyQuickTweak}
        />
      {/if}
    </div>
  {/snippet}

  {#snippet footer()}
    <div class="footer-bar">
      <button type="button" class="copy-prompt-btn" onclick={handleCopyWebChatPrompt}>
        {mode === 'refine' ? 'COPY REFINE PROMPT' : 'COPY PROMPT FOR WEB CHAT'}
      </button>
      <MG30FooterActions
        loadLabel={mode === 'refine' ? 'REFINE & LOAD TO DEVICE' : 'GENERATE & LOAD TO DEVICE'}
        disableReset={!mg30Store.isConnected || mg30Store.isResettingBypass}
        disableLoad={disableGenerate}
        onReset={() => mg30Store.resetAllBypass()}
        onLoad={handleGenerateAndLoad}
      />
    </div>
  {/snippet}
</MG30PageLayout>

<style>
  .form-container {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    overflow: auto;
    padding-right: 4px;
  }
  .top-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .mode-tabs {
    display: flex;
    gap: 8px;
  }
  .mode-tab {
    background: #1e1e1e;
    color: #9e9e9e;
    border: 1px solid #333;
    border-radius: 6px;
    padding: 7px 14px;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.6px;
    cursor: pointer;
  }
  .mode-tab.active {
    background: #1a2420;
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .revert-btn {
    background: #241e18;
    color: #ffb84d;
    border: 1px solid #ffb84d;
    border-radius: 6px;
    padding: 6px 12px;
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
  }
  .revert-btn:hover {
    background: #ffb84d;
    color: #111;
  }
  .footer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
  }
  .copy-prompt-btn {
    background: #1a2420;
    color: #00ff9d;
    border: 1px solid #00ff9d;
    border-radius: 6px;
    padding: 10px 14px;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.5px;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .copy-prompt-btn:hover {
    background: #00ff9d;
    color: #111;
  }
</style>