<script lang="ts">
  import type { SavedPreset } from "$lib/mg30/presetLibrary";
  import type { MG30FullConfig } from "$lib/mg30/types/mg30";

  interface Props {
    savedPresets: SavedPreset[];
    activePresetName: string;
    selectedBasePresetId: string;
    refinementPrompt: string;
    baseConfigJson: string;
    parsedBaseConfig: MG30FullConfig | null;
    onSelectBasePreset: () => void;
    onApplyQuickTweak: (tweak: string) => void;
  }

  let {
    savedPresets,
    activePresetName,
    selectedBasePresetId = $bindable(),
    refinementPrompt = $bindable(),
    baseConfigJson = $bindable(),
    parsedBaseConfig,
    onSelectBasePreset,
    onApplyQuickTweak,
  }: Props = $props();

  const QUICK_TWEAKS = [
    "Make it brighter for single-coils",
    "Add subtle slapback delay",
    "More amp gain & tighter low end",
    "Add lush ambient reverb",
    "Tame harsh 3k-6k highs",
  ];
</script>

<div class="refine-form">
  <div class="field field--wide">
    <label for="base-preset">Base Patch to Refine</label>
    <select
      id="base-preset"
      class="ctl"
      bind:value={selectedBasePresetId}
      onchange={onSelectBasePreset}
    >
      <option value="__last__">Active / Last Edited Patch ({activePresetName})</option>
      {#each savedPresets as preset (preset.id)}
        <option value={preset.id}>{preset.name}</option>
      {/each}
    </select>
  </div>

  <div class="field field--wide">
    <label for="refine-request">Refinement Prompt *</label>
    <input
      id="refine-request"
      class="ctl"
      bind:value={refinementPrompt}
      type="text"
      placeholder="e.g. Make it brighter, add tape echo delay, swap amp to brit800..."
    />
    <div class="chip-row">
      {#each QUICK_TWEAKS as tweak (tweak)}
        <button type="button" class="tweak-chip" onclick={() => onApplyQuickTweak(tweak)}>
          {tweak}
        </button>
      {/each}
    </div>
  </div>

  <div class="field field--wide field--grow">
    <div class="field-head">
      <label for="base-json">Current Config JSON</label>
      <span class="json-state" class:is-valid={!!parsedBaseConfig}>
        <span
          class="led"
          class:led--on={!!parsedBaseConfig}
          class:led--amber={!parsedBaseConfig}
          aria-hidden="true"
        ></span>
        {parsedBaseConfig ? "Parsed" : "Paste valid MG-30 JSON"}
      </span>
    </div>
    <textarea
      id="base-json"
      class="ctl json-mini"
      bind:value={baseConfigJson}
      rows="6"
      spellcheck="false"
      placeholder="Paste an MG-30 JSON preset here or select one above..."></textarea>
  </div>
</div>

<style>
  .refine-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .field--grow {
    flex: 0 0 auto;
  }
  .json-mini {
    min-height: 168px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.6;
    resize: vertical;
  }
  .field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .field-head label {
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .json-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-ui);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--amber);
  }
  .json-state.is-valid {
    color: var(--ink-3);
  }
  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 2px;
  }
  .tweak-chip {
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    color: var(--ink-3);
    font-family: var(--font-body);
    font-size: 11px;
    cursor: pointer;
    transition:
      color 0.12s ease,
      border-color 0.12s ease,
      background 0.12s ease;
  }
  .tweak-chip::before {
    content: "+ ";
    color: var(--ink-3);
  }
  .tweak-chip:hover {
    color: var(--ink);
    border-color: var(--amber-edge);
    background: var(--amber-wash);
  }
</style>
