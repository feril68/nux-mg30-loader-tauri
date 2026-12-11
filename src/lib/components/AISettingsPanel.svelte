<script lang="ts">
  import type { AIProvider } from '$lib/ai/storage'

  interface Props {
    isOpen: boolean
    provider: AIProvider
    geminiApiKey: string
    geminiModel: string
    ollamaModel: string
    savedMessage: string
    onToggle: () => void
    onSave: () => void
  }

  let {
    isOpen,
    provider = $bindable(),
    geminiApiKey = $bindable(),
    geminiModel = $bindable(),
    ollamaModel = $bindable(),
    savedMessage,
    onToggle,
    onSave
  }: Props = $props()

  let isGeminiSelected = $derived(provider === 'gemini')
</script>

<div class="settings-section">
  <button type="button" class="settings-header" onclick={onToggle}>
    <span class="settings-title">AI SETTINGS</span>
    <span class="settings-toggle">{isOpen ? '▲' : '▼'}</span>
  </button>

  {#if isOpen}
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
          <input
            id="gemini-key"
            bind:value={geminiApiKey}
            type="password"
            placeholder="Paste your Gemini API key"
          />
        </div>
        <div class="field">
          <label for="gemini-model">Gemini Model</label>
          <input
            id="gemini-model"
            bind:value={geminiModel}
            type="text"
            placeholder="e.g. gemini-2.5-flash"
          />
        </div>
      {:else}
        <div class="field">
          <label for="ollama-model">Ollama Model</label>
          <input
            id="ollama-model"
            bind:value={ollamaModel}
            type="text"
            placeholder="e.g. mg30-ai"
          />
        </div>
      {/if}

      <div class="settings-actions">
        <button type="button" class="save-btn" onclick={onSave}>SAVE SETTINGS</button>
        <span class="saved-note">{savedMessage || '\u00A0'}</span>
      </div>
    </div>
  {/if}
</div>

<style>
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
  label {
    color: #d4d4d4;
    font-size: 0.84rem;
  }
  input,
  select {
    width: 100%;
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 8px;
    padding: 10px 12px;
    box-sizing: border-box;
    outline: none;
  }
  input:focus,
  select:focus {
    border-color: #00ff9d;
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
</style>