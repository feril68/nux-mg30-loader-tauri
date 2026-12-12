<script lang="ts">
  interface Props {
    loadLabel: string
    resetLabel?: string
    disableReset?: boolean
    disableLoad?: boolean
    onReset: () => void
    onLoad: () => void
  }

  let {
    loadLabel,
    resetLabel = 'RESET BYPASS',
    disableReset = false,
    disableLoad = false,
    onReset,
    onLoad
  }: Props = $props()
</script>

<div class="footer-actions">
  <button class="reset-btn" disabled={disableReset} onclick={onReset}>
    {resetLabel}
  </button>
  <button class="load-btn" disabled={disableLoad} onclick={onLoad}>
    {loadLabel}
  </button>
</div>

<style>
  .footer-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .reset-btn {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    padding: 12px 18px;
    font-weight: bold;
    border-radius: 4px;
    cursor: pointer;
  }
  .reset-btn:hover:enabled {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .reset-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .load-btn {
    background: #00ff9d;
    color: #000;
    border: none;
    padding: 12px 30px;
    font-weight: bold;
    border-radius: 4px;
    cursor: pointer;
    transition: transform 0.1s, background 0.2s;
  }
  .load-btn:hover:enabled {
    background: #00cc7e;
  }
  .load-btn:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .load-btn:active:enabled {
    transform: scale(0.98);
  }
</style>