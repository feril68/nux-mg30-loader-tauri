<script lang="ts">
  import { onMount } from 'svelte'
  import { goto } from '$app/navigation'
  import MG30PageLayout from '$lib/components/MG30PageLayout.svelte'
  import MG30FooterActions from '$lib/components/MG30FooterActions.svelte'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'
  import { MG30_MESSAGES } from '$lib/mg30/constants'
  import { useOllama } from '$lib/ai/generator'
  import { savePresetToLibrary } from '$lib/mg30/presetLibrary'
  import {
    type AIProvider,
    getDefaultAISettings,
    loadAISettings,
    saveAdditionalInfo,
    saveGeneratedJsonOutput,
    saveAISettings
  } from '$lib/ai/storage'
  import { buildWebChatPrompt } from '$lib/ai/generator'

  const { generateConfig } = useOllama()

  let songName = $state('')
  let artistName = $state('')
  let instrumentName = $state('')
  let additionalInfo = $state('')
  let provider = $state<AIProvider>('gemini')
  let geminiApiKey = $state('')
  let geminiModel = $state('gemini-2.5-flash')
  let ollamaModel = $state('mg30-ai')
  let settingsSavedMessage = $state('')
  let isSettingsOpen = $state(false)

  let isGeminiSelected = $derived(provider === 'gemini')
  let disableGenerate = $derived(isGeminiSelected && !geminiApiKey.trim())

  onMount(() => {
    const settings = loadAISettings()
    provider = settings.provider
    geminiApiKey = settings.geminiApiKey
    geminiModel = settings.geminiModel
    ollamaModel = settings.ollamaModel
  })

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

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function handleGenerateAndLoad() {
    if (!songName.trim() || !instrumentName.trim()) {
      mg30Store.status = MG30_MESSAGES.aiValidationError
      return
    }
    if (provider === 'gemini' && !geminiApiKey.trim()) {
      mg30Store.status = '❌ Gemini API key is required'
      return
    }

    persistSettings()
    mg30Store.appState = 'loading'
    try {
      mg30Store.status = MG30_MESSAGES.aiGenerateStart
      const generated = await generateConfig(
        songName,
        artistName,
        instrumentName,
        additionalInfo,
        { provider, geminiApiKey, geminiModel, ollamaModel }
      )

      await mg30Store.resetAllBypass()
      mg30Store.status = MG30_MESSAGES.sendingToDevice
      await mg30Store.loadConfig(generated.config)
      mg30Store.status = MG30_MESSAGES.loadSuccess

      saveAdditionalInfo(generated.additionalInfo?.trim() || 'No additionalInfo was provided by AI.')
      saveGeneratedJsonOutput(
        JSON.stringify({ ...generated.config, additionalInfo: generated.additionalInfo }, null, 2)
      )
      const autoTitle = `${artistName ? artistName + ' - ' : ''}${songName} (${instrumentName})`
      savePresetToLibrary(autoTitle, generated.config, generated.additionalInfo)

      songName = ''
      artistName = ''
      instrumentName = ''
      additionalInfo = ''

      await wait(1200)
      mg30Store.appState = 'ready'
      mg30Store.status = MG30_MESSAGES.connected
      await goto('/ai-info')
    } catch (err) {
      console.error('AI Generate & Load Error:', err)
      mg30Store.appState = 'ready'
      mg30Store.status = `${MG30_MESSAGES.aiLoadError}: ${err instanceof Error ? err.message : String(err)}`
    }
  }
  async function handleCopyWebChatPrompt() {
    if (!songName.trim() || !instrumentName.trim()) {
      mg30Store.status = '⛔ Enter Song and Instrument before copying prompt'
      return
    }
    try {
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
          rows="6"
          spellcheck="false"
          placeholder="Describe tone preference, pickup position, amp character, etc."
        ></textarea>
      </div>
    </div>
  {/snippet}

  {#snippet footer()}
    <div class="footer-bar">
      <button type="button" class="copy-prompt-btn" onclick={handleCopyWebChatPrompt}>
        COPY PROMPT FOR WEB CHAT
      </button>
      <MG30FooterActions
        loadLabel="GENERATE & LOAD TO DEVICE"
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
    gap: 12px;
    flex: 1;
    overflow: auto;
    padding-right: 4px;
  }
  .settings-section {
    border: 1px solid #333;
    border-radius: 8px;
    padding: 12px;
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
    margin-top: 10px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
  }
  .field-textarea {
    flex: 1;
  }
  label {
    color: #d4d4d4;
    font-size: 0.88rem;
  }
  input, select, textarea {
    width: 100%;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 8px;
    padding: 12px;
    box-sizing: border-box;
    outline: none;
  }
  textarea {
    min-height: 110px;
    resize: none;
  }
  input:focus, select:focus, textarea:focus {
    border-color: #00ff9d;
  }
  .settings-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 16px;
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
  textarea {
  min-height: 76px;
  resize: none;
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