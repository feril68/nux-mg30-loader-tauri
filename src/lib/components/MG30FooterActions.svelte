<script lang="ts">
  interface Props {
    loadLabel: string;
    resetLabel?: string;
    resetTitle?: string;
    disableReset?: boolean;
    disableLoad?: boolean;
    onReset: () => void;
    onLoad: () => void;
  }

  let {
    loadLabel,
    resetLabel = "BYPASS ALL",
    resetTitle = "Bypass every block on the MG-30",
    disableReset = false,
    disableLoad = false,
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
  .load-btn {
    height: 34px;
    padding: 0 22px;
    font-size: 11px;
    letter-spacing: 0.12em;
  }
</style>
