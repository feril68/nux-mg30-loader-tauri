<script lang="ts">
  import { onMount } from "svelte";
  import MG30PageLayout from "$lib/components/MG30PageLayout.svelte";
  import MG30FooterActions from "$lib/components/MG30FooterActions.svelte";
  import PresetLibraryBar from "$lib/components/PresetLibraryBar.svelte";
  import SignalChainStrip from "$lib/components/SignalChainStrip.svelte";
  import BlockEditorDrawer from "$lib/components/BlockEditorDrawer.svelte";
  import SaveToDeviceDialog from "$lib/components/SaveToDeviceDialog.svelte";
  import { mg30Store } from "$lib/mg30/mg30State.svelte";
  import { presetLibrary } from "$lib/mg30/presetLibraryStore.svelte";
  import { JsonLoaderController } from "$lib/mg30/jsonLoaderController.svelte";
  import PresetNameDialog from "$lib/components/PresetNameDialog.svelte";
  import { renderMarkdown } from "$lib/ai/renderMarkdown";
  import type { PresetMeta } from "$lib/mg30/presetLibrary";

  const ctrl = $state(new JsonLoaderController());
  let isSaveDialogOpen = $state(false);
  let isSafetyOpen = $state(false);
  let isNameDialogOpen = $state(false);
  let nameDialogMode = $state<"save" | "rename">("save");
  let renameTargetId = $state("");
  let nameDialogInitial = $state("");
  let editorTab = $state<"patch" | "notes">("patch");
  let isNotesEditing = $state(false);

  const renderedNotes = $derived(ctrl.notes ? renderMarkdown(ctrl.notes) : "");

  function requestSavePreset() {
    if (!ctrl.needsNameSetup) {
      void ctrl.saveCurrentPreset();
      return;
    }
    nameDialogMode = "save";
    renameTargetId = "";
    nameDialogInitial = presetLibrary.presetNameInput;
    isNameDialogOpen = true;
  }

  function requestRenamePreset(id: string) {
    const preset = presetLibrary.savedPresets.find((entry) => entry.id === id);
    if (!preset) return;
    nameDialogMode = "rename";
    renameTargetId = id;
    nameDialogInitial = preset.name;
    isNameDialogOpen = true;
  }

  async function confirmPresetName(meta: PresetMeta) {
    isNameDialogOpen = false;
    if (nameDialogMode === "save") {
      await ctrl.saveCurrentPreset(meta);
      return;
    }

    const result = await presetLibrary.renamePreset(renameTargetId, meta);
    if (!result.ok) {
      mg30Store.notify("warning", `A preset called "${result.existingName}" already exists`);
      return;
    }
    mg30Store.notify("success", `Renamed to "${result.name}"`);
  }

  onMount(() => {
    void ctrl.mount();
    // Leaving the page must stop its pedal watchdog: a stale document would
    // otherwise pause live CC after the next page mounts.
    return () => ctrl.dispose();
  });

  $effect(() => {
    ctrl.syncActivePreset();
  });

  // Persist the editor draft so page changes and app restarts cannot discard
  // unsaved work. Writes are coalesced; leaving the page flushes the pending one.
  $effect(() => {
    ctrl.persistDraft();
    return () => ctrl.flushDraft();
  });

  let editorStats = $derived.by(() => {
    const text = ctrl.jsonText ?? "";
    const lines = text.length ? text.split("\n").length : 0;
    const bytes = new TextEncoder().encode(text).length;
    const size = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} kB` : `${bytes} B`;
    return `${lines} ln · ${size}`;
  });
</script>

<MG30PageLayout title="MG-30 : JSON LOADER">
  {#snippet content()}
    <PresetLibraryBar
      savedPresets={presetLibrary.savedPresets}
      bind:selectedPresetId={presetLibrary.selectedPresetId}
      bind:presetNameInput={presetLibrary.presetNameInput}
      disabledSelect={mg30Store.appState === "loading"}
      disableActions={mg30Store.appState === "loading"}
      disableLoad={!mg30Store.isConnected}
      isConnected={mg30Store.isConnected}
      pedalPresetName={mg30Store.pedalPresetName}
      isLiveCCEnabled={mg30Store.liveCCEnabled}
      disableSave={!!ctrl.warningState.message}
      disableExport={!!ctrl.warningState.message}
      canUndo={ctrl.canUndo}
      canRedo={ctrl.canRedo}
      canReset={ctrl.canReset}
      onSelectPreset={(id) => ctrl.selectPreset(id)}
      onNewPreset={() => ctrl.startNewPreset()}
      onRenamePreset={requestRenamePreset}
      onNameInput={(name) => (presetLibrary.presetNameInput = name)}
      onSave={requestSavePreset}
      onDelete={(id) => void ctrl.deleteSelectedPreset(id)}
      onPreview={() => ctrl.previewSelectedPreset()}
      onLoad={() => void ctrl.loadSelectedPreset()}
      onImportFile={(file) => void ctrl.importFile(file)}
      onBackup={() => void ctrl.backupLibrary()}
      onRestoreFile={(file) => void ctrl.restoreLibrary(file)}
      onExport={() => void ctrl.exportJson()}
      onUndo={() => ctrl.undo()}
      onRedo={() => ctrl.redo()}
      onReset={() => ctrl.resetToPresetBaseline()}
    />
    <SignalChainStrip
      chainBlocks={ctrl.chainBlocks}
      parsedConfig={ctrl.warningState.parsedConfig}
      selectedBlock={ctrl.selectedBlock}
      onSelectBlock={(block) => ctrl.selectBlock(block)}
      onReorder={(src, dst) => ctrl.blocks.reorderChain(src, dst)}
    />
    {#if ctrl.selectedBlock && ctrl.warningState.parsedConfig}
      <BlockEditorDrawer
        block={ctrl.selectedBlock}
        config={ctrl.warningState.parsedConfig}
        isConnected={mg30Store.isConnected}
        isLiveCCEnabled={mg30Store.liveCCEnabled}
        onClose={() => ctrl.selectBlock(null)}
        onModelChange={(block, model) => ctrl.blocks.changeBlockModel(block, model)}
        onSwapToggle={(block, nextSwap) => ctrl.blocks.toggleSwap(block, nextSwap)}
        onBypassToggle={(block, nextBypass) => ctrl.blocks.toggleBypass(block, nextBypass)}
        onIrMicChange={(field, value) => ctrl.blocks.changeIrMic(field, value)}
        onSliderInput={(block, key, val) => ctrl.blocks.changeBlockParam(block, key, val, false)}
        onSliderCommit={() => ctrl.blocks.commitSliderHistory()}
      />
    {/if}
    <div class="editor-container">
      <div class="editor-bar">
        <div class="editor-bar-left">
          <div class="editor-tabs" role="tablist" aria-label="Editor sections">
            <button
              type="button"
              role="tab"
              class="editor-tab"
              class:is-active={editorTab === "patch"}
              aria-selected={editorTab === "patch"}
              data-testid="tab-patch"
              onclick={() => (editorTab = "patch")}
            >
              PATCH
            </button>
            <button
              type="button"
              role="tab"
              class="editor-tab"
              class:is-active={editorTab === "notes"}
              aria-selected={editorTab === "notes"}
              data-testid="tab-notes"
              onclick={() => (editorTab = "notes")}
            >
              NOTES
            </button>
          </div>
          {#if ctrl.isModifiedFromBaseline}
            <span
              class="dirty-flag"
              data-testid="unsaved-flag"
              title="This patch differs from the preset baseline it was loaded from"
            >
              UNSAVED
            </span>
          {/if}
        </div>
        <div class="editor-bar-right">
          {#if ctrl.safetyReport}
            <button
              type="button"
              class="safety-chip"
              class:has-issues={ctrl.safetyIssues.length > 0}
              data-testid="safety-chip"
              title="Tone safety: output headroom, noise gate and feedback"
              aria-expanded={isSafetyOpen}
              onclick={() => (isSafetyOpen = !isSafetyOpen)}
            >
              SAFETY {ctrl.safetyIssues.length > 0 ? ctrl.safetyIssues.length : "OK"}
            </button>
          {/if}
          <span class="editor-stats num">{editorStats}</span>
          <button
            type="button"
            class="btn btn--small btn--ghost format-btn"
            onclick={() => ctrl.tryFormatEditorJson()}
          >
            FORMAT
          </button>
        </div>
      </div>

      {#if isSafetyOpen && ctrl.safetyReport}
        <div class="safety-panel" data-testid="safety-panel">
          <div class="safety-panel-head">
            <span class="eyebrow">Tone safety</span>
            <span class="safety-character">
              character: {ctrl.safetyReport.character} · score {ctrl.safetyReport.scoreBefore}/100
            </span>
          </div>

          {#if ctrl.safetyIssues.length === 0}
            <p class="safety-empty">
              Nothing to flag: the output stage leaves headroom, the gate is usable and feedback is
              in range.
            </p>
          {:else}
            <ul class="safety-list">
              {#each ctrl.safetyIssues as issue (issue.code)}
                <li class="safety-item" class:is-warn={issue.severity === "warn"}>
                  <span class="safety-tag">{issue.severity === "repair" ? "FIX" : "NOTE"}</span>
                  <span class="safety-text">{issue.message}</span>
                </li>
              {/each}
            </ul>
          {/if}

          <div class="safety-actions">
            {#if ctrl.canApplySafetyFixes}
              <button
                type="button"
                class="btn btn--small btn--primary"
                data-testid="safety-apply"
                onclick={() => ctrl.applySafetyFixes()}
              >
                APPLY FIXES
              </button>
            {/if}
            <button
              type="button"
              class="btn btn--small btn--ghost"
              onclick={() => (isSafetyOpen = false)}
            >
              CLOSE
            </button>
          </div>
        </div>
      {/if}
      {#if editorTab === "patch"}
        <textarea
          bind:value={ctrl.jsonText}
          spellcheck="false"
          class="json-area"
          data-testid="patch-json"
          onpaste={(e) => ctrl.handlePaste(e)}
          onblur={() => {
            ctrl.tryFormatEditorJson();
            ctrl.flushDraft();
          }}
          onkeydown={(e) => ctrl.handleEditorKeydown(e)}
          aria-label="Patch JSON"></textarea>
      {:else}
        <div class="notes-panel" data-testid="notes-panel">
          <div class="notes-head">
            <span class="eyebrow">Additional info (markdown)</span>
            <button
              type="button"
              class="btn btn--small btn--ghost"
              data-testid="notes-edit-toggle"
              onclick={() => (isNotesEditing = !isNotesEditing)}
            >
              {isNotesEditing ? "PREVIEW" : "EDIT"}
            </button>
          </div>
          {#if isNotesEditing}
            <textarea
              class="json-area notes-area"
              data-testid="notes-textarea"
              spellcheck="false"
              placeholder="Notes for this patch: how it was made, what to tweak, playing tips..."
              bind:value={ctrl.notes}
              onblur={() => ctrl.flushDraft()}
              aria-label="Patch notes in markdown"></textarea>
          {:else if renderedNotes}
            <!-- sanitised by DOMPurify in renderMarkdown -->
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            <div class="notes-view" data-testid="notes-view">{@html renderedNotes}</div>
          {:else}
            <p class="notes-empty" data-testid="notes-empty">
              No notes for this patch. Choose EDIT to write some: markdown is supported, and the
              notes are saved with the preset but never inside the patch JSON.
            </p>
          {/if}
        </div>
      {/if}
      <div class="editor-meta">
        <div
          class="editor-warning"
          data-testid="editor-warning"
          class:is-visible={!!ctrl.warningState.message}
          class:is-error={ctrl.warningState.level === "error"}
          class:is-warning={ctrl.warningState.level === "warning"}
        >
          {ctrl.warningState.message || "\u00A0"}
        </div>
        <div class="editor-hint">
          Click block: sliders · Drag: reorder · Undo/Redo: Ctrl+Z/Y · Format: Ctrl+Shift+F
        </div>
      </div>
    </div>
  {/snippet}
  {#snippet footer()}
    <MG30FooterActions
      loadLabel="LOAD TO DEVICE"
      resetLabel="BYPASS ALL"
      disableReset={!mg30Store.isConnected ||
        mg30Store.isResettingBypass ||
        mg30Store.appState === "loading"}
      disableLoad={!ctrl.canLoadToDevice}
      extraLabel="SAVE TO DEVICE"
      disableExtra={!mg30Store.isConnected || mg30Store.appState === "loading"}
      onExtra={() => (isSaveDialogOpen = true)}
      onReset={() => mg30Store.resetAllBypass()}
      onLoad={() => ctrl.loadToDevice()}
    />
  {/snippet}
</MG30PageLayout>

{#if isNameDialogOpen}
  <PresetNameDialog
    title={nameDialogMode === "save" ? "Name this preset" : "Rename preset"}
    initialName={nameDialogInitial}
    confirmLabel={nameDialogMode === "save" ? "SAVE" : "RENAME"}
    onCancel={() => (isNameDialogOpen = false)}
    onConfirm={confirmPresetName}
  />
{/if}

{#if isSaveDialogOpen}
  <SaveToDeviceDialog
    defaultName={presetLibrary.presetNameInput}
    onClose={() => (isSaveDialogOpen = false)}
    safetyWarning={ctrl.safetySummary}
    onIdentify={() => ctrl.identifyPedalPreset()}
    onSave={(name) => ctrl.saveToPedal(name)}
  />
{/if}

<style>
  .editor-container {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    padding-bottom: 4px;
  }
  .editor-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px 6px;
  }
  .editor-bar-left {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }
  .dirty-flag {
    flex: none;
    padding: 1px 5px;
    border: 1px solid var(--amber-edge);
    border-radius: 2px;
    color: var(--amber);
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.12em;
  }
  .editor-bar-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .editor-stats {
    font-size: 9px;
    letter-spacing: 0.1em;
    color: var(--ink-3);
  }
  .format-btn {
    height: 20px;
    padding: 0 7px;
    font-size: 9px;
    color: var(--ink-3);
  }
  .json-area {
    width: 100%;
    flex: 1;
    min-height: 0;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: #090b0c;
    box-shadow: inset 0 1px 5px rgb(0 0 0 / 45%);
    color: #c9cecc;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.62;
    tab-size: 2;
    resize: none;
    outline: none;
    caret-color: var(--amber);
    transition: border-color 0.12s ease;
  }
  .json-area:focus {
    border-color: var(--amber-edge);
  }
  .editor-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-top: 6px;
    min-height: 15px;
  }
  .editor-hint {
    font-family: var(--font-ui);
    font-size: 9.5px;
    letter-spacing: 0.06em;
    color: var(--ink-3);
    white-space: nowrap;
  }
  .editor-warning {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 11.5px;
    color: var(--ink-3);
    visibility: hidden;
    min-width: 0;
  }
  .editor-warning::before {
    content: "";
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
    background: currentColor;
  }
  .editor-warning.is-visible {
    visibility: visible;
  }
  .editor-warning.is-error {
    color: var(--danger);
  }
  .editor-warning.is-warning {
    color: var(--amber);
  }
  .safety-chip {
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-mono);
    font-size: 9px;
    letter-spacing: 0.1em;
    cursor: pointer;
  }
  .safety-chip:hover {
    color: var(--ink-2);
    border-color: var(--line-strong);
  }
  .safety-chip.has-issues {
    color: var(--amber);
    border-color: var(--amber-edge);
  }
  .safety-panel {
    margin-bottom: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--panel-lo);
  }
  .safety-panel-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
  }
  .safety-character {
    font-family: var(--font-mono);
    font-size: 9px;
    color: var(--ink-3);
  }
  .safety-empty {
    margin: 0 0 8px;
    font-size: 11px;
    color: var(--ink-2);
  }
  .safety-list {
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .safety-item {
    display: flex;
    gap: 8px;
    font-size: 11px;
    line-height: 1.45;
    color: var(--ink-2);
  }
  .safety-tag {
    flex-shrink: 0;
    min-width: 36px;
    font-family: var(--font-mono);
    font-size: 8.5px;
    letter-spacing: 0.1em;
    color: var(--amber);
  }
  .safety-item.is-warn .safety-tag {
    color: var(--ink-3);
  }
  .safety-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  .editor-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .editor-tab {
    height: 22px;
    padding: 0 9px;
    border: 1px solid transparent;
    border-radius: var(--r-1);
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-mono);
    font-size: 9px;
    letter-spacing: 0.1em;
    cursor: pointer;
  }
  .editor-tab:hover {
    color: var(--ink-2);
  }
  .editor-tab.is-active {
    color: var(--ink);
    border-color: var(--line-strong);
    background: rgb(255 255 255 / 4%);
  }
  .notes-panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--panel-lo);
    overflow: hidden;
  }
  .notes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border-bottom: 1px solid var(--line-soft);
  }
  .notes-area {
    flex: 1;
    min-height: 220px;
    border: 0;
    border-radius: 0;
  }
  .notes-view {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 12px 14px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-2);
  }
  .notes-view :global(h1),
  .notes-view :global(h2),
  .notes-view :global(h3) {
    margin: 14px 0 6px;
    font-family: var(--font-display);
    font-size: 13px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink);
  }
  .notes-view :global(ul) {
    margin: 6px 0;
    padding-left: 18px;
  }
  .notes-view :global(code) {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--amber);
  }
  .notes-view :global(a) {
    color: var(--amber);
  }
  .notes-empty {
    margin: 0;
    padding: 14px;
    font-size: 11px;
    line-height: 1.6;
    color: var(--ink-3);
  }
</style>
