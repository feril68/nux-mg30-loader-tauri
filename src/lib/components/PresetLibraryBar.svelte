<script lang="ts">
  import { tick } from "svelte";
  import {
    type PresetGroupMode,
    type PresetSortMode,
    type SavedPreset,
    type SortDirection,
    PRESET_GROUP_LABELS,
    PRESET_SORT_LABELS,
    defaultSortDirection,
    filterPresets,
    groupPresets,
    parsePresetName,
    presetFacets,
    sortPresets,
  } from "$lib/mg30/presetLibrary";

  interface Props {
    savedPresets: SavedPreset[];
    selectedPresetId: string;
    presetNameInput: string;
    disabledSelect?: boolean;
    disableSave?: boolean;
    disableExport?: boolean;
    disableActions?: boolean;
    disableLoad?: boolean;
    isConnected: boolean;
    /** Name of the preset the pedal reports as open, if known. */
    pedalPresetName?: string | null;
    isLiveCCEnabled: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canReset: boolean;
    onSelectPreset: (id: string) => void;
    onNewPreset: () => void;
    onRenamePreset: (id: string) => void;
    onNameInput: (name: string) => void;
    onSave: () => void;
    onDelete: (id: string) => void;
    onPreview: () => void;
    onLoad: () => void;
    onImportFile: (file: File) => void;
    onBackup: () => void;
    onRestoreFile: (file: File) => void;
    onExport: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onReset: () => void;
  }

  let {
    savedPresets,
    selectedPresetId = $bindable(),
    presetNameInput = $bindable(),
    disabledSelect = false,
    disableSave = false,
    disableExport = false,
    disableActions = false,
    disableLoad = false,
    isConnected,
    pedalPresetName = null,
    isLiveCCEnabled,
    canUndo,
    canRedo,
    canReset,
    onSelectPreset,
    onNewPreset,
    onRenamePreset,
    onNameInput,
    onSave,
    onDelete,
    onPreview,
    onLoad,
    onImportFile,
    onBackup,
    onRestoreFile,
    onExport,
    onUndo,
    onRedo,
    onReset,
  }: Props = $props();

  let fileInputRef: HTMLInputElement | null = null;
  let nameInputRef = $state<HTMLInputElement | null>(null);
  let searchQuery = $state("");
  let sortMode = $state<PresetSortMode>("recent");
  let groupMode = $state<PresetGroupMode>("none");
  let sortDirection = $state<SortDirection>("desc");
  let artistFilter = $state("");
  let instrumentFilter = $state("");
  let modelFilter = $state("");

  const facets = $derived(presetFacets(savedPresets));
  const activeFilters = $derived({
    artist: artistFilter,
    instrument: instrumentFilter,
    aiModel: modelFilter,
  });

  function changeSortMode(next: PresetSortMode) {
    sortMode = next;
    sortDirection = defaultSortDirection(next);
  }

  function toggleSortDirection() {
    sortDirection = sortDirection === "asc" ? "desc" : "asc";
  }

  const visiblePresets = $derived(
    sortPresets(filterPresets(savedPresets, searchQuery, activeFilters), sortMode, sortDirection),
  );
  const groupedPresets = $derived(groupPresets(visiblePresets, groupMode));
  const indexById = $derived(
    new Map(savedPresets.map((preset, index) => [preset.id, rowIndex[index] ?? "00"])),
  );
  let restoreInputRef = $state<HTMLInputElement | null>(null);
  let dropdownRef: HTMLDivElement | null = null;
  let triggerRef = $state<HTMLButtonElement | null>(null);
  let menuRef = $state<HTMLDivElement | null>(null);
  let isPresetMenuOpen = $state(false);
  let selectedPresetName = $derived(
    savedPresets.find((preset) => preset.id === selectedPresetId)?.name ??
      (selectedPresetId ? "Preset unavailable" : "Default preset"),
  );

  function selectPreset(id: string) {
    selectedPresetId = id;
    onSelectPreset(id);
  }

  function previewPreset(id: string) {
    selectPreset(id);
    onPreview();
    closeMenu(true);
  }

  function loadPreset(id: string) {
    selectPreset(id);
    onLoad();
    closeMenu(true);
  }

  // Deleting a saved patch is irreversible, so the first click only arms the
  // button; a second click within the timeout commits.
  let pendingDeleteId = $state<string | null>(null);
  let pendingDeleteTimer: ReturnType<typeof setTimeout> | null = null;

  function clearPendingDelete() {
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
    pendingDeleteId = null;
  }

  function requestDelete(id: string) {
    if (pendingDeleteId === id) {
      clearPendingDelete();
      onDelete(id);
      return;
    }
    if (pendingDeleteTimer) clearTimeout(pendingDeleteTimer);
    pendingDeleteId = id;
    pendingDeleteTimer = setTimeout(() => {
      pendingDeleteId = null;
      pendingDeleteTimer = null;
    }, 5000);
  }

  function handleWindowClick(event: MouseEvent) {
    if (
      isPresetMenuOpen &&
      dropdownRef &&
      event.target instanceof Node &&
      !dropdownRef.contains(event.target)
    ) {
      isPresetMenuOpen = false;
      clearPendingDelete();
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      closeMenu();
    }
  }

  function closeMenu(restoreFocus = false) {
    if (!isPresetMenuOpen) return;
    isPresetMenuOpen = false;
    clearPendingDelete();
    if (restoreFocus) triggerRef?.focus();
  }

  function toggleMenu(openWithKeyboard: boolean) {
    if (isPresetMenuOpen) {
      closeMenu();
      return;
    }
    isPresetMenuOpen = true;
    clearPendingDelete();
    if (openWithKeyboard) {
      void tick().then(focusInitialMenuItem);
    }
  }

  function menuItems(): HTMLElement[] {
    if (!menuRef) return [];
    return Array.from(menuRef.querySelectorAll<HTMLElement>("button:not(:disabled)"));
  }

  /** Land on the selected patch rather than the menu's library tools. */
  function focusInitialMenuItem() {
    const items = menuItems();
    if (items.length === 0) return;
    const selectedAction = menuRef?.querySelector<HTMLElement>(
      ".preset-menu-row.selected button:not(:disabled)",
    );
    (selectedAction ?? items[0]).focus();
  }

  function focusMenuItem(index: number) {
    const items = menuItems();
    if (items.length === 0) return;
    const wrapped = ((index % items.length) + items.length) % items.length;
    items[wrapped]?.focus();
  }

  // Disclosure with a short action list: Tab still works, arrows are a shortcut.
  function handleMenuKeydown(event: KeyboardEvent) {
    const items = menuItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusMenuItem(current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusMenuItem(current - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusMenuItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusMenuItem(items.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
    }
  }

  function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      onImportFile(file);
    }
    input.value = "";
  }

  function handleNewPreset() {
    onNewPreset();
    closeMenu(false);
    void tick().then(() => nameInputRef?.focus());
  }

  function handleRestoreChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      onRestoreFile(file);
    }
    input.value = "";
  }

  const pedalNameDiffers = $derived(
    Boolean(pedalPresetName) &&
      pedalPresetName!.trim().toLowerCase() !== presetNameInput.trim().toLowerCase(),
  );

  let rowIndex = $derived(savedPresets.map((_, index) => String(index + 1).padStart(2, "0")));
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<div class="library-bar">
  <div class="preset-row">
    <div class="preset-dropdown" bind:this={dropdownRef}>
      <button
        type="button"
        class="preset-dropdown-trigger"
        data-testid="preset-trigger"
        bind:this={triggerRef}
        aria-expanded={isPresetMenuOpen}
        aria-controls={isPresetMenuOpen ? "preset-menu" : undefined}
        aria-label={`PATCH. ${selectedPresetName}. ${
          isPresetMenuOpen ? "Collapse" : "Expand"
        } the preset list.`}
        disabled={disabledSelect}
        onclick={(event) => toggleMenu(event.detail === 0)}
      >
        <span class="trigger-label">PATCH</span>
        <span class="selected-preset" title={selectedPresetName}>{selectedPresetName}</span>
        <svg
          class="dropdown-chevron"
          class:is-open={isPresetMenuOpen}
          viewBox="0 0 9 6"
          aria-hidden="true"
        >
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

      {#if isPresetMenuOpen}
        <div
          class="preset-menu"
          id="preset-menu"
          data-testid="preset-menu"
          bind:this={menuRef}
          role="group"
          aria-label="Patch list"
        >
          <div class="preset-menu-heading">
            <span class="eyebrow">Patch library</span>
            <div class="menu-tools">
              <button
                type="button"
                class="preset-action"
                title="Write every saved preset to one backup file"
                onkeydown={handleMenuKeydown}
                onclick={onBackup}
              >
                BACKUP
              </button>
              <button
                type="button"
                class="preset-action"
                title="Merge a library backup file into this library"
                onkeydown={handleMenuKeydown}
                onclick={() => restoreInputRef?.click()}
              >
                RESTORE
              </button>
              <span class="menu-count num">{String(savedPresets.length).padStart(2, "0")}</span>
            </div>
          </div>
          <input
            bind:this={restoreInputRef}
            data-testid="restore-input"
            type="file"
            accept=".json,application/json"
            style="display: none"
            onchange={handleRestoreChange}
          />
          <div
            class="preset-menu-row"
            data-testid="preset-row"
            class:selected={selectedPresetId === ""}
            data-preset-id="default"
          >
            <span class="preset-index num">00</span>
            <span class="preset-name">Default preset</span>
            <div class="preset-actions">
              <button
                type="button"
                class="preset-action"
                disabled={disableActions}
                aria-label="Preview default preset"
                onkeydown={handleMenuKeydown}
                onclick={() => previewPreset("")}
              >
                PREVIEW
              </button>
              <button
                type="button"
                class="preset-action primary"
                disabled={disableActions || disableLoad}
                aria-label="Load default preset"
                onkeydown={handleMenuKeydown}
                onclick={() => loadPreset("")}
              >
                LOAD
              </button>
            </div>
          </div>
          <div class="preset-menu-search">
            <input
              class="ctl menu-search-input"
              type="search"
              placeholder="Search name, artist, instrument, model..."
              aria-label="Search presets"
              data-testid="preset-search"
              bind:value={searchQuery}
            />
            <select
              class="ctl menu-sort"
              aria-label="Sort presets"
              data-testid="preset-sort"
              value={sortMode}
              onchange={(event) =>
                changeSortMode((event.currentTarget as HTMLSelectElement).value as PresetSortMode)}
            >
              {#each Object.entries(PRESET_SORT_LABELS) as [value, label] (value)}
                <option {value}>{label}</option>
              {/each}
            </select>
            <button
              type="button"
              class="ctl menu-direction"
              data-testid="preset-sort-direction"
              aria-label={sortDirection === "asc" ? "Sort descending" : "Sort ascending"}
              title={sortDirection === "asc" ? "Ascending" : "Descending"}
              onclick={toggleSortDirection}
            >
              {sortDirection === "asc" ? "↑" : "↓"}
            </button>
            <select
              class="ctl menu-sort"
              aria-label="Group presets"
              data-testid="preset-group-by"
              bind:value={groupMode}
            >
              {#each Object.entries(PRESET_GROUP_LABELS) as [value, label] (value)}
                <option {value}>{label}</option>
              {/each}
            </select>
          </div>

          <div class="preset-menu-filters">
            <select
              class="ctl menu-filter"
              aria-label="Filter by artist"
              data-testid="filter-artist"
              bind:value={artistFilter}
            >
              <option value="">All artists</option>
              {#each facets.artists as artist (artist)}
                <option value={artist}>{artist}</option>
              {/each}
            </select>
            <select
              class="ctl menu-filter"
              aria-label="Filter by instrument"
              data-testid="filter-instrument"
              bind:value={instrumentFilter}
            >
              <option value="">All instruments</option>
              {#each facets.instruments as instrument (instrument)}
                <option value={instrument}>{instrument}</option>
              {/each}
            </select>
            <select
              class="ctl menu-filter"
              aria-label="Filter by model"
              data-testid="filter-model"
              bind:value={modelFilter}
            >
              <option value="">All models</option>
              {#each facets.models as model (model)}
                <option value={model}>{model}</option>
              {/each}
            </select>
          </div>
          {#snippet presetRow(preset: SavedPreset)}
            {@const meta = preset.meta ?? parsePresetName(preset.name)}
            <div
              class="preset-menu-row"
              data-testid="preset-row"
              class:selected={selectedPresetId === preset.id}
              data-preset-id={preset.id}
            >
              <span class="preset-index num">{indexById.get(preset.id) ?? "00"}</span>
              <span class="preset-name" title={preset.name}>
                <span class="preset-title">{meta.song || preset.name}</span>
                {#if meta.artist || meta.instrument || meta.aiModel}
                  <span class="preset-meta" data-testid="preset-meta">
                    {[meta.artist, meta.instrument, meta.aiModel].filter(Boolean).join(" · ")}
                  </span>
                {/if}
              </span>
              <div class="preset-actions">
                <button
                  type="button"
                  class="preset-action"
                  disabled={disableActions}
                  aria-label={`Rename ${preset.name}`}
                  title="Rename this preset"
                  onkeydown={handleMenuKeydown}
                  onclick={() => {
                    closeMenu(false);
                    onRenamePreset(preset.id);
                  }}
                >
                  RENAME
                </button>
                <button
                  type="button"
                  class="preset-action"
                  disabled={disableActions}
                  aria-label={`Preview ${preset.name}`}
                  onkeydown={handleMenuKeydown}
                  onclick={() => previewPreset(preset.id)}
                >
                  PREVIEW
                </button>
                <button
                  type="button"
                  class="preset-action primary"
                  disabled={disableActions || disableLoad}
                  aria-label={`Load ${preset.name}`}
                  onkeydown={handleMenuKeydown}
                  onclick={() => loadPreset(preset.id)}
                >
                  LOAD
                </button>
                <button
                  type="button"
                  class="preset-action danger"
                  class:is-confirming={pendingDeleteId === preset.id}
                  disabled={disableActions}
                  aria-label={pendingDeleteId === preset.id
                    ? `Confirm delete ${preset.name}`
                    : `Delete ${preset.name}`}
                  title={pendingDeleteId === preset.id
                    ? "Click again to delete this preset permanently"
                    : "Delete this preset"}
                  onkeydown={handleMenuKeydown}
                  onclick={() => requestDelete(preset.id)}
                >
                  {pendingDeleteId === preset.id ? "CONFIRM" : "DELETE"}
                </button>
              </div>
            </div>
          {/snippet}

          {#if visiblePresets.length === 0}
            {#if savedPresets.length === 0}
              <p class="empty-preset-list">No saved presets yet.</p>
            {:else}
              <p class="empty-preset-list" data-testid="preset-no-match">
                No preset matches “{searchQuery}”.
              </p>
            {/if}
          {:else if groupMode === "none"}
            {#each visiblePresets as preset (preset.id)}
              {@render presetRow(preset)}
            {/each}
          {:else}
            {#each groupedPresets as group (group.title)}
              <div class="preset-group-head" data-testid="preset-group">
                <span>{group.title}</span>
                <span class="num">{String(group.presets.length).padStart(2, "0")}</span>
              </div>
              {#each group.presets as preset (preset.id)}
                {@render presetRow(preset)}
              {/each}
            {/each}
          {/if}
          <button
            type="button"
            class="preset-new"
            data-testid="preset-new"
            onkeydown={handleMenuKeydown}
            onclick={handleNewPreset}
          >
            <span class="preset-new-plus" aria-hidden="true">+</span>
            <span class="preset-new-label">New preset</span>
            <span class="preset-new-hint">name it, then SAVE</span>
          </button>
        </div>
      {/if}
    </div>

    <span
      class="live-state"
      data-testid="live-state"
      class:enabled={isConnected && isLiveCCEnabled}
      class:action-needed={isConnected && !isLiveCCEnabled}
      title={!isConnected
        ? "The MG-30 is not connected over USB."
        : isLiveCCEnabled
          ? "Live CC is active: edits are sent to the pedal as you make them."
          : "Preview only: load this patch to the device to enable Live CC control."}
    >
      <span
        class="led"
        class:led--on={isConnected && isLiveCCEnabled}
        class:led--amber={isConnected && !isLiveCCEnabled}
        class:led--danger={!isConnected}
        aria-hidden="true"
      ></span>
      {!isConnected
        ? "OFFLINE"
        : isLiveCCEnabled
          ? "LIVE CC ENABLED"
          : "PREVIEW · LOAD TO DEVICE FOR LIVE CC"}
    </span>
  </div>

  <div class="library-tools">
    <input
      bind:value={presetNameInput}
      bind:this={nameInputRef}
      oninput={(e) => onNameInput((e.target as HTMLInputElement).value)}
      type="text"
      placeholder="Preset name..."
      class="ctl lib-input"
      aria-label="Preset name"
    />

    <div class="tool-group">
      <button type="button" class="btn btn--small lib-btn" disabled={disableSave} onclick={onSave}>
        SAVE
      </button>
      <button type="button" class="btn btn--small lib-btn" onclick={() => fileInputRef?.click()}>
        IMPORT
      </button>
      <button
        type="button"
        class="btn btn--small lib-btn"
        disabled={disableExport}
        onclick={onExport}
      >
        EXPORT
      </button>
    </div>

    <span class="rule" aria-hidden="true"></span>

    <div class="tool-group">
      <button
        type="button"
        class="btn btn--small lib-btn"
        disabled={!canUndo}
        onclick={onUndo}
        title="Undo (Ctrl/Cmd + Z)"
      >
        UNDO
      </button>
      <button
        type="button"
        class="btn btn--small lib-btn"
        disabled={!canRedo}
        onclick={onRedo}
        title="Redo (Ctrl/Cmd + Y)"
      >
        REDO
      </button>
    </div>

    <button
      type="button"
      class="btn btn--small btn--danger lib-btn lib-btn--reset"
      disabled={!canReset || disableActions}
      onclick={onReset}
      title="Discard edits and reload the baseline patch to the MG-30"
    >
      REVERT
    </button>
  </div>

  <div class="pedal-line" data-testid="pedal-preset">
    <span class="pedal-dot" class:is-live={isLiveCCEnabled} aria-hidden="true"></span>
    <span class="pedal-prefix">MG-30</span>
    <span class="pedal-sep" aria-hidden="true">·</span>
    <span
      class="pedal-name"
      class:is-divergent={pedalNameDiffers}
      title="The preset the MG-30 currently has open"
    >
      {#if !isConnected}
        not connected
      {:else}
        {pedalPresetName || "preset unknown"}
      {/if}
    </span>
    {#if pedalNameDiffers && isConnected}
      <span class="pedal-note">differs from the name above</span>
    {/if}
  </div>

  <input
    bind:this={fileInputRef}
    type="file"
    accept=".json,application/json"
    style="display: none"
    onchange={handleFileChange}
  />
</div>

<style>
  .library-bar {
    display: flex;
    flex-direction: column;
    gap: 7px;
    flex-shrink: 0;
    margin-bottom: 11px;
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 4%);
  }
  .preset-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .preset-dropdown {
    position: relative;
    flex: 1;
    min-width: 260px;
  }
  .preset-dropdown-trigger {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    height: 34px;
    padding: 0 11px 0 0;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    box-shadow: inset 0 1px 3px rgb(0 0 0 / 55%);
    text-align: left;
    cursor: pointer;
    transition: border-color 0.12s ease;
  }
  .preset-dropdown-trigger:hover:enabled {
    border-color: var(--line-strong);
  }
  .preset-dropdown-trigger[aria-expanded="true"] {
    border-color: var(--amber-edge);
  }
  .preset-dropdown-trigger:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .trigger-label {
    display: flex;
    align-items: center;
    align-self: stretch;
    padding: 0 10px;
    border-right: 1px solid var(--line);
    border-radius: 2px 0 0 2px;
    background: linear-gradient(#1c2123, #141819);
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }
  .selected-preset {
    flex: 1;
    min-width: 0;
    color: var(--ink);
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dropdown-chevron {
    width: 9px;
    height: 6px;
    flex: none;
    color: var(--ink-3);
    transition: transform 0.15s ease;
  }
  .dropdown-chevron.is-open {
    transform: rotate(180deg);
    color: var(--amber);
  }

  .preset-menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 6px);
    left: 0;
    width: min(100%, 720px);
    max-height: min(58vh, 420px);
    overflow: auto;
    border: 1px solid #333a3e;
    border-radius: var(--r-2);
    background: #121516;
    box-shadow: var(--shadow-pop);
  }
  .preset-menu-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line-soft);
    position: sticky;
    top: 0;
    background: #121516;
  }
  .menu-tools {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .menu-count {
    font-size: 9.5px;
    color: var(--ink-3);
  }
  .preset-menu-row {
    display: grid;
    grid-template-columns: 22px minmax(80px, 1fr) auto;
    align-items: center;
    gap: 10px;
    padding: 5px 10px 5px 10px;
    border-bottom: 1px solid var(--line-soft);
    border-left: 2px solid transparent;
  }
  .preset-menu-row:last-child {
    border-bottom: 0;
  }
  .preset-menu-row:hover {
    background: #171b1d;
  }
  .preset-menu-row.selected {
    border-left-color: var(--amber);
    background: #191712;
  }
  .preset-index {
    font-size: 9.5px;
    color: var(--ink-3);
  }
  .preset-menu-row.selected .preset-index {
    color: var(--amber);
  }
  .preset-name {
    color: var(--ink-2);
    font-size: 12.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preset-menu-row:hover .preset-name,
  .preset-menu-row.selected .preset-name {
    color: var(--ink);
  }
  .preset-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .preset-action {
    height: 22px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: var(--r-1);
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      color 0.12s ease,
      background 0.12s ease,
      border-color 0.12s ease;
  }
  .preset-action:hover:enabled {
    color: var(--ink);
    background: var(--panel-hi);
    border-color: var(--line);
  }
  .preset-action.primary {
    color: var(--amber);
    border-color: rgb(229 160 60 / 30%);
  }
  .preset-action.primary:hover:enabled {
    background: var(--amber);
    border-color: var(--amber);
    color: var(--ink-inv);
  }
  .preset-action.danger:hover:enabled {
    color: var(--danger);
    border-color: rgb(224 113 104 / 45%);
    background: var(--danger-wash);
  }
  .preset-action.danger.is-confirming,
  .preset-action.danger.is-confirming:hover:enabled {
    color: #170b09;
    background: var(--danger);
    border-color: var(--danger);
    font-weight: 700;
  }
  .preset-action:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .empty-preset-list {
    margin: 0;
    padding: 16px 12px;
    color: var(--ink-3);
    font-size: 12px;
  }

  .live-state {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 24px;
    padding: 0 10px;
    flex: none;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--panel-lo);
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.13em;
    white-space: nowrap;
  }
  .live-state.enabled {
    color: var(--ink-2);
    border-color: #2b3a33;
  }
  .live-state.action-needed {
    color: var(--ink-2);
    border-color: rgb(229 160 60 / 38%);
  }

  .library-tools {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .lib-input {
    flex: 1 1 160px;
    min-width: 110px;
    height: 28px;
  }
  .pedal-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    padding: 5px 2px 0;
    border-top: 1px solid var(--line-soft);
    font-family: var(--font-mono);
    font-size: 9.5px;
    letter-spacing: 0.06em;
    color: var(--ink-3);
  }
  .pedal-dot {
    width: 5px;
    height: 5px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--ink-3);
  }
  .pedal-dot.is-live {
    background: var(--amber);
  }
  .pedal-prefix {
    flex-shrink: 0;
    font-size: 8.5px;
    letter-spacing: 0.14em;
    color: var(--ink-3);
  }
  .pedal-sep {
    flex-shrink: 0;
    color: var(--line-strong);
  }
  .pedal-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-2);
  }
  .pedal-name.is-divergent {
    color: var(--amber);
  }
  .pedal-note {
    flex-shrink: 0;
    font-size: 8.5px;
    letter-spacing: 0.08em;
    color: var(--amber);
    opacity: 0.85;
  }
  .tool-group {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }
  .rule {
    width: 1px;
    height: 18px;
    flex: none;
    background: var(--line);
  }
  .lib-btn--reset {
    margin-left: auto;
  }
  @media (max-width: 960px) {
    .library-tools {
      flex-wrap: wrap;
    }
    .lib-btn--reset {
      margin-left: 0;
    }
  }
  .preset-menu-search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line-soft);
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--panel);
  }
  .menu-search-input {
    flex: 1 1 auto;
    width: auto;
    min-width: 140px;
    height: 26px;
    font-size: 11px;
  }
  .menu-sort {
    flex: 0 0 auto;
    width: auto;
    min-width: 96px;
    height: 26px;
    font-size: 10px;
  }
  .preset-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preset-menu-filters {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line-soft);
    position: sticky;
    top: 38px;
    z-index: 1;
    background: var(--panel);
  }
  .menu-filter {
    flex: 1 1 0;
    width: auto;
    min-width: 0;
    height: 26px;
    font-size: 10px;
  }
  .menu-direction {
    flex: 0 0 auto;
    width: 28px;
    height: 26px;
    padding: 0;
    font-size: 12px;
    line-height: 1;
    cursor: pointer;
  }
  .preset-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px 4px;
    border-top: 1px solid var(--line-soft);
    background: var(--panel-lo);
    font-family: var(--font-mono);
    font-size: 8.5px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .preset-new {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: 0;
    border-top: 1px solid var(--line-soft);
    background: transparent;
    color: var(--ink-2);
    font-family: var(--font-ui);
    font-size: 11px;
    text-align: left;
    cursor: pointer;
  }
  .preset-new:hover,
  .preset-new:focus-visible {
    background: rgb(255 255 255 / 4%);
    color: var(--ink);
  }
  .preset-new-plus {
    width: 18px;
    text-align: center;
    font-family: var(--font-mono);
    color: var(--amber);
  }
  .preset-new-label {
    flex: 1;
  }
  .preset-new-hint {
    font-family: var(--font-mono);
    font-size: 8.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
</style>
