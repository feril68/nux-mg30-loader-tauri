<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import MG30PageLayout from "$lib/components/MG30PageLayout.svelte";
  import MG30FooterActions from "$lib/components/MG30FooterActions.svelte";
  import AISettingsPanel from "$lib/components/AISettingsPanel.svelte";
  import NewToneForm from "$lib/components/NewToneForm.svelte";
  import RefinePatchForm from "$lib/components/RefinePatchForm.svelte";
  import { mg30Store } from "$lib/mg30/mg30State.svelte";
  import { presetRepository } from "$lib/mg30/presetRepository.svelte";
  import { parsePresetName, type SavedPreset } from "$lib/mg30/presetLibrary";
  import { parseCleanMG30Config } from "$lib/mg30/mg30JsonValidation";
  import type { MG30FullConfig } from "$lib/mg30/types/mg30";
  import {
    type AIProvider,
    type DeepSeekThinking,
    type PatchCharacter,
    type PatchSafetyMode,
    getDefaultAISettings,
    loadAISettings,
    saveAISettings,
  } from "$lib/ai/storage";
  import {
    type LoaderMode,
    appendQuickTweak,
    copyAiWebChatPrompt,
    resolveBasePresetById,
    resolveInitialBaseConfig,
    revertPreviousAiConfig,
    runAiGenerateAndLoadWorkflow,
  } from "$lib/ai/workflow";

  let mode = $state<LoaderMode>("create");
  let songName = $state("");
  let artistName = $state("");
  let instrumentName = $state("");
  let additionalInfo = $state("");

  let savedPresets = $state<SavedPreset[]>([]);

  function uniqueValues(values: string[]): string[] {
    const trimmed = values.map((value) => value.trim()).filter(Boolean);
    return [...new Set(trimmed)].sort((a, b) => a.localeCompare(b));
  }

  const artistSuggestions = $derived(
    uniqueValues(
      savedPresets.map((preset) => (preset.meta ?? parsePresetName(preset.name)).artist),
    ),
  );
  const instrumentSuggestions = $derived(
    uniqueValues(
      savedPresets.map((preset) => (preset.meta ?? parsePresetName(preset.name)).instrument),
    ),
  );
  let selectedBasePresetId = $state("__last__");
  let baseConfigJson = $state("");
  let basePresetLabel = $state("Last Generated Patch");
  let refinementPrompt = $state("");
  let previousConfigBackup = $state<MG30FullConfig | null>(null);

  let provider = $state<AIProvider>("gemini");
  let geminiApiKey = $state("");
  let geminiModel = $state("gemini-2.5-flash");
  let ollamaModel = $state("mg30-ai");
  let deepseekApiKey = $state("");
  let deepseekModel = $state("deepseek-flash");
  let deepseekThinking = $state<DeepSeekThinking>("high");
  let safetyMode = $state<PatchSafetyMode>("repair");
  let character = $state<PatchCharacter>("auto");
  let settingsSavedMessage = $state("");
  let isSettingsOpen = $state(false);

  let isGeminiSelected = $derived(provider === "gemini");
  let parsedBaseConfig = $derived(parseCleanMG30Config(baseConfigJson));
  let disableGenerate = $derived(
    mg30Store.appState === "loading" ||
      (isGeminiSelected && !geminiApiKey.trim()) ||
      (provider === "deepseek" && !deepseekApiKey.trim()) ||
      (mode === "refine" && (!parsedBaseConfig || !refinementPrompt.trim())),
  );

  function currentWorkflowParams() {
    return {
      mode,
      settings: {
        provider,
        geminiApiKey,
        geminiModel,
        ollamaModel,
        deepseekApiKey,
        deepseekModel,
        deepseekThinking,
        safetyMode,
        character,
      },
      createInput: { songName, artistName, instrumentName, additionalInfo },
      refineInput: { parsedBaseConfig, refinementPrompt, basePresetLabel },
    };
  }

  function syncBaseConfig(force = false) {
    const resolved = resolveInitialBaseConfig(baseConfigJson, force);
    if (!resolved) return;
    savedPresets = resolved.savedPresets;
    selectedBasePresetId = resolved.selectedBasePresetId;
    baseConfigJson = resolved.baseConfigJson;
    basePresetLabel = resolved.basePresetLabel;
  }

  onMount(() => {
    void (async () => {
      try {
        const { settings } = await loadAISettings();
        provider = settings.provider;
        geminiApiKey = settings.geminiApiKey;
        geminiModel = settings.geminiModel;
        ollamaModel = settings.ollamaModel;
        deepseekApiKey = settings.deepseekApiKey ?? "";
        deepseekModel = settings.deepseekModel ?? "deepseek-flash";
        deepseekThinking = settings.deepseekThinking ?? "high";
        safetyMode = settings.safetyMode ?? "repair";
        character = settings.character ?? "auto";
        // The base-patch picker reads the shared library, which loads from disk.
        await presetRepository.ensureLoaded();
        syncBaseConfig(true);
      } catch (err) {
        console.error("AI Loader mount error:", err);
        mg30Store.notify("error", err instanceof Error ? err.message : String(err));
      }
    })();
  });

  function handleSelectBasePreset() {
    const next = resolveBasePresetById(
      selectedBasePresetId,
      savedPresets,
      baseConfigJson,
      basePresetLabel,
    );
    baseConfigJson = next.baseConfigJson;
    basePresetLabel = next.basePresetLabel;
  }

  function applyQuickTweak(tweak: string) {
    refinementPrompt = appendQuickTweak(refinementPrompt, tweak);
  }

  async function persistSettings() {
    const fallback = getDefaultAISettings();
    const saved = await saveAISettings({
      provider,
      geminiApiKey: geminiApiKey.trim(),
      geminiModel: geminiModel.trim() || fallback.geminiModel,
      ollamaModel: ollamaModel.trim() || fallback.ollamaModel,
      deepseekApiKey: deepseekApiKey.trim(),
      deepseekModel: deepseekModel.trim() || fallback.deepseekModel,
      deepseekThinking,
      safetyMode,
      character,
    });
    provider = saved.settings.provider;
    geminiApiKey = saved.settings.geminiApiKey;
    geminiModel = saved.settings.geminiModel;
    ollamaModel = saved.settings.ollamaModel;
    deepseekApiKey = saved.settings.deepseekApiKey ?? "";
    deepseekModel = saved.settings.deepseekModel ?? "deepseek-flash";
    deepseekThinking = saved.settings.deepseekThinking ?? "high";
    safetyMode = saved.settings.safetyMode ?? "repair";
    character = saved.settings.character ?? "auto";
    settingsSavedMessage = "Settings saved";

    if (saved.warning) {
      mg30Store.notify("warning", saved.warning);
      return;
    }
    mg30Store.notify("success", "AI settings saved");
  }

  function canPersistBeforeRun() {
    if (provider === "gemini" && !geminiApiKey.trim()) return false;
    if (mode === "create" && (!songName.trim() || !instrumentName.trim())) return false;
    if (mode === "refine" && (!parsedBaseConfig || !refinementPrompt.trim())) return false;
    return true;
  }

  async function handleGenerateAndLoad() {
    if (canPersistBeforeRun()) {
      await persistSettings();
    }
    const result = await runAiGenerateAndLoadWorkflow(currentWorkflowParams());
    if (result.savedPresets) savedPresets = result.savedPresets;
    if (result.previousConfigBackup !== undefined)
      previousConfigBackup = result.previousConfigBackup;
    if (result.nextBaseConfigJson) baseConfigJson = result.nextBaseConfigJson;
    if (result.nextBasePresetLabel) basePresetLabel = result.nextBasePresetLabel;
    if (result.resetCreateForm) {
      songName = "";
      artistName = "";
      instrumentName = "";
      additionalInfo = "";
    }
    if (result.resetRefinePrompt) {
      refinementPrompt = "";
    }
    if (result.ok) {
      await goto(resolve("/ai-info"));
    }
  }

  async function handleRevertPrevious() {
    const reverted = await revertPreviousAiConfig(previousConfigBackup, basePresetLabel);
    if (!reverted.ok) return;
    if (reverted.nextBaseConfigJson) {
      baseConfigJson = reverted.nextBaseConfigJson;
    }
    previousConfigBackup = null;
  }

  async function handleCopyWebChatPrompt() {
    try {
      const message = await copyAiWebChatPrompt(currentWorkflowParams());
      mg30Store.notify(message.kind, message.text);
    } catch (err) {
      mg30Store.notify("error", err instanceof Error ? err.message : String(err));
    }
  }
</script>

<MG30PageLayout title="MG-30 : AI INTEGRATION LOADER">
  {#snippet content()}
    <div class="form-container">
      <div class="top-controls">
        <div class="mode-tabs" role="group" aria-label="Loader mode">
          <button
            type="button"
            class="mode-tab"
            class:active={mode === "create"}
            aria-pressed={mode === "create"}
            onclick={() => (mode = "create")}
          >
            NEW TONE
          </button>
          <button
            type="button"
            class="mode-tab"
            class:active={mode === "refine"}
            aria-pressed={mode === "refine"}
            onclick={() => {
              mode = "refine";
              syncBaseConfig(false);
            }}
          >
            REFINE CURRENT PATCH
          </button>
        </div>

        {#if previousConfigBackup}
          <button type="button" class="btn btn--small revert-btn" onclick={handleRevertPrevious}>
            REVERT PREVIOUS
          </button>
        {/if}
      </div>

      <AISettingsPanel
        isOpen={isSettingsOpen}
        bind:provider
        bind:geminiApiKey
        bind:geminiModel
        bind:ollamaModel
        bind:deepseekApiKey
        bind:deepseekModel
        bind:deepseekThinking
        bind:safetyMode
        savedMessage={settingsSavedMessage}
        onToggle={() => (isSettingsOpen = !isSettingsOpen)}
        onSave={() => void persistSettings()}
      />

      <section class="form-card">
        <div class="card-head">
          <span class="eyebrow">{mode === "create" ? "Tone brief" : "Refinement brief"}</span>
          <span class="card-hint">* required</span>
        </div>
        <div class="card-body">
          {#if mode === "create"}
            <NewToneForm
              bind:songName
              bind:artistName
              bind:instrumentName
              bind:additionalInfo
              {artistSuggestions}
              {instrumentSuggestions}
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

          <div class="character-row">
            <label class="eyebrow" for="tone-character">Tone character</label>
            <select
              id="tone-character"
              class="ctl character-select"
              data-testid="character-select"
              bind:value={character}
            >
              <option value="auto">Auto-detect</option>
              <option value="clean">Clean</option>
              <option value="driven">Crunch &amp; drive</option>
              <option value="lofi">Lo-fi / crackle</option>
            </select>
            <span class="character-hint">
              {character === "lofi"
                ? "Dirt is kept; only artefacts are fixed."
                : character === "clean"
                  ? "Output overload and noise are repaired."
                  : character === "driven"
                    ? "Drive is kept; overload and noise are repaired."
                    : "Inferred from the brief and the patch."}
            </span>
          </div>
        </div>
        <p class="card-foot">
          {mode === "create"
            ? "Generating saves the patch to your library, sends it to the pedal, then opens its notes."
            : "The prompt is applied to the base patch above: block order, models, and parameters can all change."}
        </p>
      </section>
    </div>
  {/snippet}

  {#snippet footer()}
    <div class="footer-bar">
      <button type="button" class="copy-prompt-btn btn" onclick={handleCopyWebChatPrompt}>
        {mode === "refine" ? "COPY REFINE PROMPT" : "COPY PROMPT FOR WEB CHAT"}
      </button>
      <MG30FooterActions
        loadLabel={mode === "refine" ? "REFINE & LOAD TO DEVICE" : "GENERATE & LOAD TO DEVICE"}
        disableReset={!mg30Store.isConnected ||
          mg30Store.isResettingBypass ||
          mg30Store.appState === "loading"}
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
    min-height: 0;
    align-self: center;
    width: 100%;
    max-width: 880px;
    overflow-y: auto;
    overflow-x: hidden;
    padding-right: 2px;
  }
  .top-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .mode-tabs {
    display: flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--panel-lo);
    box-shadow: inset 0 1px 3px rgb(0 0 0 / 55%);
    width: fit-content;
  }
  .mode-tab {
    position: relative;
    height: 28px;
    padding: 0 14px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      color 0.12s ease,
      background 0.12s ease;
  }
  .mode-tab:hover {
    color: var(--ink-2);
  }
  .mode-tab.active {
    color: var(--ink);
    background: linear-gradient(#242b2e, #1b2022);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 7%),
      0 1px 2px rgb(0 0 0 / 50%);
  }
  .mode-tab.active::after {
    content: "";
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 2px;
    height: 1.5px;
    border-radius: 2px;
    background: var(--amber);
    box-shadow: 0 0 6px rgb(229 160 60 / 45%);
  }
  .revert-btn {
    color: var(--amber);
    border-color: var(--amber-edge);
    background: transparent;
  }
  .revert-btn:hover:enabled {
    color: var(--ink-inv);
    border-color: var(--amber);
    background: var(--amber);
  }
  .form-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 0 0 auto;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 4%);
  }
  .card-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .card-foot {
    margin: 0;
    padding-top: 11px;
    border-top: 1px solid var(--line-soft);
    font-size: 11px;
    color: var(--ink-3);
  }
  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .card-hint {
    font-family: var(--font-ui);
    font-size: 9px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .footer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
  }
  .copy-prompt-btn {
    color: var(--ink-2);
    border-color: var(--line);
  }
  .copy-prompt-btn:hover:enabled {
    color: var(--amber);
    border-color: var(--amber-edge);
    background: var(--amber-wash);
  }
  @media (max-width: 760px) {
    .footer-bar {
      flex-direction: column-reverse;
      align-items: stretch;
    }
  }
  .character-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line-soft);
  }
  .character-select {
    height: 28px;
    min-width: 150px;
  }
  .character-hint {
    min-width: 0;
    font-size: 10px;
    line-height: 1.4;
    color: var(--ink-3);
  }
</style>
