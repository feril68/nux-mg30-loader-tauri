<script lang="ts">
  import type { AIProvider, DeepSeekThinking, PatchSafetyMode } from "$lib/ai/storage";

  interface Props {
    isOpen: boolean;
    provider: AIProvider;
    geminiApiKey: string;
    geminiModel: string;
    ollamaModel: string;
    deepseekApiKey: string;
    deepseekModel: string;
    deepseekThinking: DeepSeekThinking;
    safetyMode: PatchSafetyMode;
    savedMessage: string;
    onToggle: () => void;
    onSave: () => void;
  }

  let {
    isOpen,
    provider = $bindable(),
    geminiApiKey = $bindable(),
    geminiModel = $bindable(),
    ollamaModel = $bindable(),
    deepseekApiKey = $bindable(),
    deepseekModel = $bindable(),
    deepseekThinking = $bindable(),
    safetyMode = $bindable(),
    savedMessage,
    onToggle,
    onSave,
  }: Props = $props();

  let isGeminiSelected = $derived(provider === "gemini");
  let summary = $derived(
    provider === "gemini"
      ? geminiModel || "gemini"
      : provider === "deepseek"
        ? deepseekModel || "deepseek"
        : ollamaModel || "ollama",
  );
</script>

<section class="settings-section" class:is-open={isOpen}>
  <button type="button" class="settings-header" aria-expanded={isOpen} onclick={onToggle}>
    <span class="settings-title">AI SETTINGS</span>
    <span class="settings-summary num">
      {summary}
    </span>
    <svg class="settings-chevron" class:is-open={isOpen} viewBox="0 0 9 6" aria-hidden="true">
      <path
        d="M1 1l3.5 3.5L8 1"
        fill="none"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </button>

  {#if isOpen}
    <div class="settings-content">
      <div class="settings-grid">
        <div class="field">
          <label for="provider">Provider</label>
          <select id="provider" class="ctl" bind:value={provider}>
            <option value="gemini">Gemini API</option>
            <option value="ollama">Ollama (Local)</option>
            <option value="deepseek">DeepSeek API</option>
          </select>
        </div>

        {#if isGeminiSelected}
          <div class="field">
            <label for="gemini-key">Gemini API Key *</label>
            <input
              id="gemini-key"
              class="ctl"
              bind:value={geminiApiKey}
              type="password"
              placeholder="Paste your Gemini API key"
            />
          </div>
          <div class="field">
            <label for="gemini-model">Gemini Model</label>
            <input
              id="gemini-model"
              class="ctl"
              bind:value={geminiModel}
              type="text"
              placeholder="e.g. gemini-2.5-flash"
            />
          </div>
        {:else if provider === "deepseek"}
          <div class="field">
            <label for="deepseek-key">DeepSeek API Key *</label>
            <input
              id="deepseek-key"
              class="ctl"
              bind:value={deepseekApiKey}
              type="password"
              placeholder="Paste your DeepSeek API key"
            />
          </div>
          <div class="field">
            <label for="deepseek-model">DeepSeek Model</label>
            <input
              id="deepseek-model"
              class="ctl"
              bind:value={deepseekModel}
              type="text"
              placeholder="e.g. deepseek-flash"
            />
          </div>
          <div class="field">
            <label for="deepseek-thinking">Thinking</label>
            <select
              id="deepseek-thinking"
              class="ctl"
              data-testid="deepseek-thinking-select"
              bind:value={deepseekThinking}
            >
              <option value="high">On · high (default)</option>
              <option value="low">On · low (faster)</option>
              <option value="max">On · max (slowest)</option>
              <option value="off">Off</option>
            </select>
          </div>
        {:else}
          <div class="field">
            <label for="ollama-model">Ollama Model</label>
            <input
              id="ollama-model"
              class="ctl"
              bind:value={ollamaModel}
              type="text"
              placeholder="e.g. mg30-ai"
            />
          </div>
        {/if}
      </div>

      <div class="field">
        <label for="safety-mode">Patch safety</label>
        <select
          id="safety-mode"
          class="ctl"
          data-testid="safety-mode-select"
          bind:value={safetyMode}
        >
          <option value="repair">Repair (recommended)</option>
          <option value="warn">Warn only</option>
          <option value="off">Off</option>
        </select>
      </div>
      <p class="safety-note">
        Repair fixes output overload, ungated noise and runaway feedback in generated patches.
        Deliberate fuzz or lo-fi dirt is never clamped, only warned about.
      </p>

      <div class="settings-actions">
        <button type="button" class="btn btn--small" onclick={onSave}>SAVE SETTINGS</button>
        <span class="saved-note">{savedMessage || "\u00A0"}</span>
      </div>
    </div>
  {/if}
</section>

<style>
  .settings-section {
    flex-shrink: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
    overflow: hidden;
  }
  .settings-section.is-open {
    border-color: #333a3e;
  }
  .settings-header {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 38px;
    padding: 0 12px;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .settings-header:hover {
    background: rgb(255 255 255 / 2%);
  }
  .settings-title {
    font-family: var(--font-ui);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--ink-2);
  }
  .settings-summary {
    margin-left: auto;
    font-size: 10.5px;
    color: var(--ink-3);
  }
  .settings-chevron {
    width: 9px;
    height: 6px;
    flex: none;
    color: var(--ink-3);
    transition: transform 0.15s ease;
  }
  .settings-chevron.is-open {
    transform: rotate(180deg);
    color: var(--amber);
  }
  .settings-content {
    padding: 12px;
    border-top: 1px solid var(--line-soft);
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
    max-width: 780px;
  }
  .safety-note {
    margin: 0 0 10px;
    font-size: 10px;
    line-height: 1.5;
    color: var(--ink-3);
  }
  .settings-actions {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 14px;
  }
  .saved-note {
    font-size: 11px;
    color: var(--ink-3);
  }
</style>
