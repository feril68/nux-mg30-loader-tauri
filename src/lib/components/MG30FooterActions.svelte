<script lang="ts">
  interface Props {
    loadLabel: string;
    resetLabel?: string;
    resetTitle?: string;
    disableReset?: boolean;
    disableLoad?: boolean;
    /** Optional third action placed before the primary one (e.g. save to device). */
    extraLabel?: string;
    extraTitle?: string;
    disableExtra?: boolean;
    onExtra?: () => void;
    onReset: () => void;
    onLoad: () => void;
  }

  let {
    loadLabel,
    resetLabel = "BYPASS ALL",
    resetTitle = "Bypass every block on the MG-30",
    disableReset = false,
    disableLoad = false,
    extraLabel,
    extraTitle,
    disableExtra = false,
    onExtra,
    onReset,
    onLoad,
  }: Props = $props();
</script>

<div class="footer-actions">
  <button
    type="button"
    class="reset-btn btn btn--ghost"
    title={resetTitle}
    disabled={disableReset}
    onclick={onReset}
  >
    {resetLabel}
  </button>
  {#if extraLabel}
    <button
      type="button"
      class="extra-btn btn btn--ghost"
      title={extraTitle ?? extraLabel}
      data-testid="footer-extra"
      disabled={disableExtra}
      onclick={onExtra}
    >
      {extraLabel}
    </button>
  {/if}
  <button type="button" class="load-btn btn btn--primary" disabled={disableLoad} onclick={onLoad}>
    {loadLabel}
  </button>
</div>

<style>
  .footer-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }
  .reset-btn {
    color: var(--ink-3);
  }
  .reset-btn:hover:enabled {
    color: var(--ink-2);
    background: transparent;
    border-color: transparent;
    text-decoration: underline;
    text-underline-offset: 3px;
    text-decoration-color: var(--line-strong);
  }
  .extra-btn {
    height: 34px;
    padding: 0 12px;
    border-color: var(--line);
    color: var(--ink-2);
    font-size: 10px;
    letter-spacing: 0.1em;
  }
  .extra-btn:hover:enabled {
    color: var(--ink);
    border-color: var(--line-strong);
  }
  .load-btn {
    height: 34px;
    padding: 0 22px;
    font-size: 11px;
    letter-spacing: 0.12em;
  }
</style>
