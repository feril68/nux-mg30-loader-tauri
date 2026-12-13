<script lang="ts">
  import { onMount, tick } from "svelte";
  import { PRESET_NAME_MAX, sanitizeDeviceName } from "$lib/mg30/core/presetCodec";
  import { formatFrameLog } from "$lib/mg30/presetTransfer";

  interface PedalPresetInfo {
    program: number;
    editBufferName: string;
    storedName: string;
    identified: boolean;
    editBufferHeader?: string;
    storedHeader?: string;
  }

  interface Props {
    defaultName: string;
    onClose: () => void;
    /** Reads which preset the pedal has open, for the confirmation line. */
    onIdentify: () => Promise<PedalPresetInfo>;
    onSave: (name: string) => Promise<{ program: number; name: string; verified: boolean }>;
    /** Set when the patch has a tone-safety problem worth warning about. */
    safetyWarning?: string | null;
  }

  let { defaultName, onClose, onIdentify, onSave, safetyWarning = null }: Props = $props();

  // The default is a starting value by design: typing must not be overwritten.
  // svelte-ignore state_referenced_locally
  let nameInput = $state(defaultName.slice(0, PRESET_NAME_MAX));
  let preset = $state<PedalPresetInfo | null>(null);
  let phase = $state<"loading" | "ready" | "saving" | "done">("loading");
  let message = $state("");
  let copied = $state(false);
  let panelRef: HTMLElement | null = null;

  const cleanName = $derived(sanitizeDeviceName(nameInput));
  const canSave = $derived(
    phase === "ready" && Boolean(preset?.identified) && cleanName.length > 0,
  );

  onMount(() => {
    void tick().then(() => panelRef?.focus());
    void identify();
  });

  async function identify() {
    phase = "loading";
    message = "";
    try {
      preset = await onIdentify();
      phase = "ready";
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
      phase = "ready";
    }
  }

  async function save() {
    phase = "saving";
    message = "";
    try {
      const result = await onSave(cleanName);
      message = result.verified
        ? `Saved "${result.name}" to preset ${result.program} on the pedal and verified it.`
        : `Wrote "${result.name}" to preset ${result.program}, but the read-back did not match.`;
      phase = "done";
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
      phase = "ready";
    }
  }

  async function copyLog() {
    try {
      await navigator.clipboard.writeText(formatFrameLog());
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<section
  class="save-dialog"
  role="dialog"
  aria-modal="true"
  aria-labelledby="save-dialog-title"
  tabindex="-1"
  bind:this={panelRef}
  onkeydown={handleKeydown}
>
  <h2 id="save-dialog-title" class="dialog-title">Save to pedal</h2>

  <p class="dialog-hint">
    Stores the patch in the preset the pedal currently has open, with the name below ({PRESET_NAME_MAX}
    printable ASCII characters maximum).
  </p>

  {#if safetyWarning}
    <p class="dialog-warning" data-testid="save-safety-warning">⚠ {safetyWarning}</p>
  {/if}

  {#if phase === "loading"}
    <p class="dialog-result" data-testid="save-target">Reading the pedal…</p>
  {:else if preset}
    <div class="dialog-target" data-testid="save-target">
      {#if preset.identified}
        Preset <strong>{preset.program}</strong> · {preset.storedName || "(no name)"}
      {:else}
        <span class="target-warning">
          Could not match the patch on the pedal, so saving is blocked. Reload the patch with LOAD
          TO DEVICE and retry.
        </span>
        <span class="target-detail">edit buffer: {preset.editBufferHeader ?? "?"}</span>
        <span class="target-detail">
          preset {preset.program}: {preset.storedHeader ?? "no reply"}
        </span>
        <button type="button" class="btn btn-ghost log-btn" onclick={copyLog}>
          {copied ? "COPIED" : "COPY MIDI LOG"}
        </button>
      {/if}
    </div>
  {/if}

  <label class="field">
    <span class="field-label">Name</span>
    <input
      type="text"
      maxlength={PRESET_NAME_MAX}
      data-testid="save-name"
      bind:value={nameInput}
      disabled={phase === "saving" || phase === "done"}
    />
    <span class="field-hint">{cleanName.length}/{PRESET_NAME_MAX}</span>
  </label>

  {#if message}
    <p class="dialog-error" role="alert">{message}</p>
  {/if}

  <div class="dialog-actions">
    {#if phase === "done"}
      <button type="button" class="btn btn-primary" onclick={onClose}>DONE</button>
    {:else}
      <button type="button" class="btn btn-ghost" onclick={onClose}>CANCEL</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="save-confirm-btn"
        disabled={!canSave}
        onclick={save}
      >
        {phase === "saving" ? "SAVING…" : "SAVE"}
      </button>
    {/if}
  </div>
</section>

<style>
  .save-dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 60;
    width: min(420px, calc(100vw - 48px));
    padding: 20px 22px 18px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-2, 4px);
    background: var(--panel);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }
  .dialog-title {
    margin: 0 0 6px;
    font-family: var(--font-ui);
    font-size: 13px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--ink);
  }
  .dialog-hint,
  .dialog-target,
  .dialog-result,
  .dialog-error {
    margin: 0 0 14px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
  }
  .dialog-target {
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink);
  }
  .dialog-target strong {
    color: var(--amber);
  }
  .dialog-error {
    color: var(--danger, #e06c5a);
  }
  .target-warning {
    display: block;
    color: var(--ink-2);
    line-height: 1.5;
  }
  .target-detail {
    display: block;
    margin-top: 4px;
    font-size: 9.5px;
    color: var(--ink-3);
    word-break: break-all;
  }
  .log-btn {
    margin-top: 6px;
    height: 26px;
    padding: 0 10px;
    font-size: 9px;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
  }
  .field-label {
    min-width: 52px;
    font-size: 10px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .field input {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .field input:focus-visible {
    outline: 1px solid var(--amber-edge);
    outline-offset: 1px;
  }
  .field-hint {
    min-width: 42px;
    font-family: var(--font-mono);
    font-size: 9px;
    color: var(--ink-3);
    text-align: right;
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
</style>
