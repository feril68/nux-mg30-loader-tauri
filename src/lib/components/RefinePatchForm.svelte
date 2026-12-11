<script lang="ts">
  import type { SavedPreset } from '$lib/mg30/presetLibrary'
  import type { MG30FullConfig } from '$lib/mg30/types/mg30'

  interface Props {
    savedPresets: SavedPreset[]
    activePresetName: string
    selectedBasePresetId: string
    refinementPrompt: string
    baseConfigJson: string
    parsedBaseConfig: MG30FullConfig | null
    onSelectBasePreset: () => void
    onApplyQuickTweak: (tweak: string) => void
  }

  let {
    savedPresets,
    activePresetName,
    selectedBasePresetId = $bindable(),
    refinementPrompt = $bindable(),
    baseConfigJson = $bindable(),
    parsedBaseConfig,
    onSelectBasePreset,
    onApplyQuickTweak
  }: Props = $props()

  const QUICK_TWEAKS = [
    'Make it brighter for single-coils',
    'Add subtle slapback delay',
    'More amp gain & tighter low end',
    'Add lush ambient reverb',
    'Tame harsh 3k-6k highs'
  ]
</script>

<div class="field">
  <label for="base-preset">Base Patch to Refine</label>
  <select id="base-preset" bind:value={selectedBasePresetId} onchange={onSelectBasePreset}>
    <option value="__last__">Active / Last Edited Patch ({activePresetName})</option>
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
    {#each QUICK_TWEAKS as tweak (tweak)}
      <button type="button" class="tweak-chip" onclick={() => onApplyQuickTweak(tweak)}>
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

<style>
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
  input,
  select,
  textarea {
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
  input:focus,
  select:focus,
  textarea:focus {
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
</style>