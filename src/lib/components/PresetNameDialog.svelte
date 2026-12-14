<script lang="ts">
  import { composePresetName, parsePresetName, type PresetMeta } from "$lib/mg30/presetLibrary";

  interface Props {
    title: string;
    initialName: string;
    confirmLabel?: string;
    onCancel: () => void;
    onConfirm: (meta: PresetMeta) => void;
  }

  let { title, initialName, confirmLabel = "SAVE", onCancel, onConfirm }: Props = $props();

  // Captured once: the dialog is mounted per edit, so the starting name is fixed.
  const fields = $state<PresetMeta>((() => parsePresetName(initialName))());

  const meta = $derived<PresetMeta>({ ...fields });
  const composed = $derived(composePresetName(meta));
  const canConfirm = $derived(fields.song.trim().length > 0);
  const missing = $derived(
    [
      !fields.artist.trim() ? "artist" : "",
      !fields.instrument.trim() ? "instrument" : "",
      !fields.aiModel.trim() ? "model" : "",
    ].filter(Boolean),
  );

  function submit() {
    if (!canConfirm) return;
    onConfirm(meta);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  }

  const nameFields: { key: keyof PresetMeta; label: string; placeholder: string }[] = [
    { key: "artist", label: "Artist", placeholder: "e.g. Metallica" },
    { key: "song", label: "Song", placeholder: "e.g. One" },
    { key: "instrument", label: "Instrument", placeholder: "e.g. Guitar" },
    { key: "aiModel", label: "AI model", placeholder: "e.g. gemini-2.5-flash" },
  ];
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="dialog-backdrop" role="presentation" onclick={onCancel}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    tabindex="-1"
    aria-label={title}
    data-testid="preset-name-dialog"
    onclick={(event) => event.stopPropagation()}
  >
    <div class="dialog-head">
      <span class="dialog-title">{title}</span>
      <span class="dialog-hint">Names follow ARTIST_SONG_INSTRUMENT_MODEL</span>
    </div>

    <div class="name-grid">
      {#each nameFields as field (field.key)}
        <label class="name-field">
          <span>{field.label}</span>
          <input
            class="ctl"
            type="text"
            bind:value={fields[field.key]}
            placeholder={field.placeholder}
            data-testid={`name-${field.key}`}
          />
        </label>
      {/each}
    </div>

    <div class="name-preview">
      <span class="eyebrow">Preset name</span>
      <span class="preview-text" data-testid="name-preview">{composed}</span>
    </div>

    {#if missing.length > 0}
      <p class="name-warning">
        Missing {missing.join(", ")}: the preset will still save, but it will not group with the
        others under that column.
      </p>
    {/if}

    <div class="dialog-actions">
      <button type="button" class="btn btn--ghost" onclick={onCancel}>CANCEL</button>
      <button
        type="button"
        class="btn btn--primary"
        data-testid="name-confirm"
        disabled={!canConfirm}
        onclick={submit}
      >
        {confirmLabel}
      </button>
    </div>
  </div>
</div>

<style>
  .dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgb(0 0 0 / 62%);
    backdrop-filter: blur(2px);
  }
  .dialog {
    width: min(520px, 100%);
    padding: 16px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-3);
    background: linear-gradient(var(--panel), #101314);
    box-shadow: 0 24px 60px rgb(0 0 0 / 55%);
  }
  .dialog-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 12px;
  }
  .dialog-title {
    font-family: var(--font-display);
    font-size: 15px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .dialog-hint {
    font-family: var(--font-mono);
    font-size: 8.5px;
    letter-spacing: 0.1em;
    color: var(--ink-3);
  }
  .name-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 12px;
  }
  .name-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .name-preview {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--panel-lo);
  }
  .preview-text {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .name-warning {
    margin: 8px 0 0;
    font-size: 10px;
    line-height: 1.5;
    color: var(--amber);
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 14px;
  }
</style>
