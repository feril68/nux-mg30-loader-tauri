<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import {
    clearDiagnostics,
    formatDiagnostics,
    loadDiagnostics,
    recordDiagnostic,
    type DiagnosticEntry,
  } from "$lib/diagnostics";

  let entries = $state<DiagnosticEntry[]>([]);
  let statusMessage = $state("");

  let errorMessage = $derived(page.error?.message ?? "The page could not be loaded.");

  onMount(() => {
    recordDiagnostic("note", `Route ${page.status}: ${page.error?.message ?? "unknown error"}`);
    entries = loadDiagnostics();
  });

  async function copyDiagnostics() {
    const report = formatDiagnostics(entries);
    try {
      await navigator.clipboard.writeText(report);
      statusMessage = "Diagnostics copied";
    } catch {
      statusMessage = "Copy failed — select the text below";
    }
  }

  function clearReport() {
    clearDiagnostics();
    entries = [];
    statusMessage = "Diagnostics cleared";
  }
</script>

<div class="error-shell">
  <div class="error-card">
    <div class="error-mark" aria-hidden="true">
      <span class="error-mark-mg">MG</span>
      <span class="error-mark-30">30</span>
    </div>

    <p class="eyebrow">Something went wrong</p>
    <h1>{page.status}</h1>
    <p class="error-message">{errorMessage}</p>

    <div class="error-actions">
      <button type="button" class="btn" onclick={() => location.reload()}> RELOAD APP </button>
      <button type="button" class="btn btn--primary" onclick={() => goto(resolve("/"))}>
        GO TO JSON LOADER
      </button>
    </div>

    {#if entries.length > 0}
      <section class="error-diagnostics">
        <div class="diagnostics-head">
          <span class="eyebrow">Recent errors</span>
          <div class="diagnostics-tools">
            <button type="button" class="btn btn--small" onclick={copyDiagnostics}> COPY </button>
            <button type="button" class="btn btn--small btn--ghost" onclick={clearReport}>
              CLEAR
            </button>
          </div>
        </div>
        <pre class="diagnostics-body" data-testid="diagnostics-report">{formatDiagnostics(
            entries,
          )}</pre>
        {#if statusMessage}
          <p class="diagnostics-status">{statusMessage}</p>
        {/if}
      </section>
    {/if}
  </div>
</div>

<style>
  .error-shell {
    display: grid;
    place-items: center;
    height: 100%;
    padding: 24px;
    background:
      radial-gradient(900px 320px at 50% -140px, rgb(229 160 60 / 6%), transparent 70%), var(--base);
    overflow: auto;
  }
  .error-card {
    width: min(560px, 100%);
  }
  .error-mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    width: 44px;
    height: 44px;
    margin-bottom: 18px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-2);
    background: linear-gradient(#1b2022, #121516);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 6%);
    font-family: var(--font-ui);
    line-height: 1;
    color: var(--amber);
  }
  .error-mark-mg {
    font-size: 14px;
    font-weight: 600;
  }
  .error-mark-30 {
    font-size: 8px;
    letter-spacing: 0.26em;
    text-indent: 0.26em;
    color: var(--ink-3);
  }
  h1 {
    margin: 6px 0 0;
    font-family: var(--font-ui);
    font-size: 34px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--ink);
  }
  .error-message {
    margin: 8px 0 0;
    max-width: 52ch;
    color: var(--ink-2);
    font-size: 13px;
    line-height: 1.55;
  }
  .error-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 20px;
  }
  .error-diagnostics {
    margin-top: 26px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
  }
  .diagnostics-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .diagnostics-tools {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .diagnostics-body {
    margin: 10px 0 0;
    max-height: 190px;
    overflow: auto;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: #090b0c;
    color: #c9cecc;
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .diagnostics-status {
    margin: 8px 0 0;
    font-size: 11px;
    color: var(--ink-3);
  }
</style>
