<script lang="ts">
  import { onMount } from 'svelte'
  import { goto } from '$app/navigation'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import { MG30_MESSAGES } from '$lib/mg30/constants'
  import {
    useOllama,
    buildWebChatPrompt,
    buildWebChatRefinePrompt
  } from '$lib/ai/generator'
  import {
    type SavedPreset,
    loadSavedPresets,
    savePresetToLibrary
  } from '$lib/mg30/presetLibrary'
  import { stripPresetMetadata } from '$lib/json/paste'
  import { isMG30FullConfigLike } from '$lib/mg30/mg30JsonValidation'
  import type { MG30FullConfig } from '$lib/mg30/types/mg30'
  import {
    type AIProvider,
    getDefaultAISettings,
    loadAISettings,
    loadGeneratedJsonOutput,
    saveAdditionalInfo,
    saveGeneratedJsonOutput,
    saveAISettings
  } from '$lib/ai/storage'

  const { generateConfig, refineConfig } = useOllama()

  type LoaderMode = 'create' | 'refine'

  const QUICK_TWEAKS = [
    'Make it brighter for single-coils',
    'Add subtle slapback delay',
    'More amp gain & tighter low end',
    'Add lush ambient reverb',
    'Tame harsh 3k-6k highs'
  ]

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

  let parsedBaseConfig = $derived.by<MG30FullConfig | null>(() => {
    if (!baseConfigJson.trim()) return null
    try {
      const parsed = JSON.parse(baseConfigJson) as Record<string, unknown>
      const { cleaned } = stripPresetMetadata(parsed)
      return isMG30FullConfigLike(cleaned) ? (cleaned as MG30FullConfig) : null
    } catch {
      return null
    }
  })

  let disableGenerate = $derived(
    (isGeminiSelected && !geminiApiKey.trim()) ||
      (mode === 'refine' && (!parsedBaseConfig || !refinementPrompt.trim()))
  )

  function syncBaseConfigFromStorage() {
    savedPresets = loadSavedPresets()
    if (mg30Store.activeConfig) {
      baseConfigJson = JSON.stringify(mg30Store.activeConfig, null, 2)
      selectedBasePresetId = '__last__'
      basePresetLabel = mg30Store.activePresetName || 'Active Editor Patch'
      return
    }
    const lastRaw = loadGeneratedJsonOutput()
    if (lastRaw.trim()) {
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
    syncBaseConfigFromStorage()
  })

  function handleSelectBasePreset() {
    if (selectedBasePresetId === '__last__') {
      baseConfigJson = loadGeneratedJsonOutput()
      basePresetLabel = 'Last Generated Patch'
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
    if (provider === 'gemini' && !geminiApiKey.trim()) {
      mg30Store.status = '❌ Gemini API key is required'
      return
    }

    if (mode === 'create' && (!songName.trim() || !instrumentName.trim())) {
      mg30Store.status = MG30_MESSAGES.aiValidationError
      return
    }

    if (mode === 'refine') {
      if (!parsedBaseConfig) {
        mg30Store.status = '⛔ Select or paste a valid MG-30 JSON config to refine'
        return
      }
      if (!refinementPrompt.trim()) {
        mg30Store.status = '⛔ Describe how you want to refine the tone'
        return
      }
    }

    persistSettings()
    mg30Store.appState = 'loading'

    try {
      mg30Store.status =
        mode === 'refine' ? '🎛 Refining patch with AI...' : MG30_MESSAGES.aiGenerateStart

      const settings = { provider, geminiApiKey, geminiModel, ollamaModel }

      if (mode === 'refine' && parsedBaseConfig) {
        previousConfigBackup = structuredClone(parsedBaseConfig)
      }

      const generated =
        mode === 'refine' && parsedBaseConfig
          ? await refineConfig(parsedBaseConfig, refinementPrompt.trim(), settings)
          : await generateConfig(songName, artistName, instrumentName, additionalInfo, settings)

      const autoTitle =
        mode === 'refine'
          ? `${basePresetLabel} (Refined)`
          : `${artistName ? artistName + ' - ' : ''}${songName} (${instrumentName})`

      const formattedJson = JSON.stringify(
        { ...generated.config, additionalInfo: generated.additionalInfo },
        null,
        2
      )

      saveAdditionalInfo(generated.additionalInfo?.trim() || 'No additionalInfo was provided by AI.')
      saveGeneratedJsonOutput(formattedJson)
      savedPresets = savePresetToLibrary(autoTitle, generated.config, generated.additionalInfo)

      if (mode === 'create') {
        songName = ''
        artistName = ''
        instrumentName = ''
        additionalInfo = ''
      } else {
        baseConfigJson = formattedJson
        basePresetLabel = autoTitle
        refinementPrompt = ''
      }

      if (mg30Store.isConnected) {
        const loaded = await mg30Store.loadPresetToDevice(generated.config, autoTitle, {
          postResetDelayMs: 0,
          completionDelayMs: 1200,
          errorPrefix: MG30_MESSAGES.aiLoadError
        })
        if (!loaded) return
      } else {
        mg30Store.appState = 'ready'
        mg30Store.status = `Saved "${autoTitle}". Connect MG-30 to load to device.`
      }

      await goto('/ai-info')
    } catch (err) {
      console.error('AI Generate & Load Error:', err)
      mg30Store.appState = 'ready'
      mg30Store.status = `${MG30_MESSAGES.aiLoadError}: ${err instanceof Error ? err.message : String(err)}`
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
      if (mode === 'refine') {
        if (!parsedBaseConfig || !refinementPrompt.trim()) {
          mg30Store.status = '⛔ Provide a valid base JSON and refinement request first'
          return
        }
        const prompt = buildWebChatRefinePrompt(parsedBaseConfig, refinementPrompt.trim())
        await navigator.clipboard.writeText(prompt)
        mg30Store.status = '📋 Refine prompt copied! Paste into Gemini/ChatGPT'
        return
      }

      if (!songName.trim() || !instrumentName.trim()) {
        mg30Store.status = '⛔ Enter Song and Instrument before copying prompt'
        return
      }
      const prompt = await buildWebChatPrompt(
        songName.trim(),
        artistName.trim(),
        instrumentName.trim(),
        additionalInfo.trim()
      )
      await navigator.clipboard.writeText(prompt)
      mg30Store.status = '📋 Prompt copied! Paste into Gemini/ChatGPT, then paste the reply in JSON Loader'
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
              if (!baseConfigJson.trim()) syncBaseConfigFromStorage()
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

      <div class="settings-section">
        <button type="button" class="settings-header" onclick={() => (isSettingsOpen = !isSettingsOpen)}>
          <span class="settings-title">AI SETTINGS</span>
          <span class="settings-toggle">{isSettingsOpen ? '▲' : '▼'}</span>
        </button>
        {#if isSettingsOpen}
          <div class="settings-content">
            <div class="field">
              <label for="provider">Provider</label>
              <select id="provider" bind:value={provider}>
                <option value="gemini">Gemini API</option>
                <option value="ollama">Ollama (Local)</option>
              </select>
            </div>
            {#if isGeminiSelected}
              <div class="field">
                <label for="gemini-key">Gemini API Key *</label>
                <input id="gemini-key" bind:value={geminiApiKey} type="password" placeholder="Paste your Gemini API key" />
              </div>
              <div class="field">
                <label for="gemini-model">Gemini Model</label>
                <input id="gemini-model" bind:value={geminiModel} type="text" placeholder="e.g. gemini-2.5-flash" />
              </div>
            {:else}
              <div class="field">
                <label for="ollama-model">Ollama Model</label>
                <input id="ollama-model" bind:value={ollamaModel} type="text" placeholder="e.g. mg30-ai" />
              </div>
            {/if}
            <div class="settings-actions">
              <button type="button" class="save-btn" onclick={persistSettings}>SAVE SETTINGS</button>
              <span class="saved-note">{settingsSavedMessage || '\u00A0'}</span>
            </div>
          </div>
        {/if}
      </div>

      {#if mode === 'create'}
        <div class="field">
          <label for="song">Song Name *</label>
          <input id="song" bind:value={songName} type="text" placeholder="e.g. Enter Sandman" />
        </div>
        <div class="field">
          <label for="artist">Artist Name</label>
          <input id="artist" bind:value={artistName} type="text" placeholder="e.g. Metallica" />
        </div>
        <div class="field">
          <label for="instrument">Instrument Name *</label>
          <input id="instrument" bind:value={instrumentName} type="text" placeholder="e.g. Electric Guitar" />
        </div>
        <div class="field field-textarea">
          <label for="notes">Additional Info</label>
          <textarea
            id="notes"
            bind:value={additionalInfo}
            rows="4"
            spellcheck="false"
            placeholder="Describe tone preference, pickup position, amp character, etc."
          ></textarea>
        </div>
      {:else}
        <div class="field">
          <label for="base-preset">Base Patch to Refine</label>
          <select id="base-preset" bind:value={selectedBasePresetId} onchange={handleSelectBasePreset}>
            <option value="__last__">Active / Last Edited Patch ({mg30Store.activePresetName})</option>
            {#each savedPresets as preset (preset.id)}
              <option value={preset.id}>{preset.name}</option>
            {/each}
          </select>
        </div>

        <div class="field">
          <label for="refine-request">Refinement Prompt *</label>
          <input
            id="refine-request"
            bind:value={refinementPrompt}
            type="text"
            placeholder="e.g. Make it brighter, add tape echo delay, swap amp to brit800..."
          />
          <div class="chip-row">
            {#each QUICK_TWEAKS as tweak}
              <button type="button" class="tweak-chip" onclick={() => applyQuickTweak(tweak)}>
                + {tweak}
              </button>
            {/each}
          </div>
        </div>

        <div class="field field-textarea">
          <label for="base-json">
            Current Config JSON {parsedBaseConfig ? '✓ Valid' : '⚠ Paste valid MG-30 JSON'}
          </label>
          <textarea
            id="base-json"
            bind:value={baseConfigJson}
            rows="6"
            spellcheck="false"
            class="json-mini"
            placeholder="Paste an MG-30 JSON preset here or select one above..."
          ></textarea>
        </div>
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
  .settings-section {
    border: 1px solid #333;
    border-radius: 8px;
    padding: 10px 12px;
  }
  .settings-header {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
  }
  .settings-title {
    color: #00ff9d;
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 1px;
  }
  .settings-toggle {
    color: #8f8f8f;
    font-size: 0.9rem;
  }
  .settings-content {
    margin-top: 8px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field-textarea {
    flex: 1;
    min-height: 0;
  }
  label {
    color: #d4d4d4;
    font-size: 0.84rem;
  }
  input, select, textarea {
    width: 100%;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 8px;
    padding: 10px 12px;
    box-sizing: border-box;
    outline: none;
  }
  textarea {
    min-height: 76px;
    resize: none;
  }
  .json-mini {
    font-family: 'Fira Code', monospace;
    font-size: 12px;
    flex: 1;
  }
  input:focus, select:focus, textarea:focus {
    border-color: #00ff9d;
  }
  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 2px;
  }
  .tweak-chip {
    background: #191919;
    color: #bdbdbd;
    border: 1px solid #333;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 0.72rem;
    cursor: pointer;
  }
  .tweak-chip:hover {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .settings-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 12px;
  }
  .save-btn {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 8px 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .save-btn:hover {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .saved-note {
    color: #8f8f8f;
    font-size: 0.8rem;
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