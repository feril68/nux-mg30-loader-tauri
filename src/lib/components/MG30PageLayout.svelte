<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { MG30_MESSAGES } from "$lib/mg30/constants";
  import { activityDismissDelay } from "$lib/mg30/activity";
  import { mg30Store } from "$lib/mg30/mg30State.svelte";
  import { checkForUpdates, currentAppVersion } from "$lib/updates";

  interface Props {
    title: string;
    content: Snippet;
    footer?: Snippet;
  }

  let { title, content, footer }: Props = $props();

  let isLoading = $derived(mg30Store.appState === "loading");

  // The full-screen overlay is only for the very first device search. Once that
  // resolves the shell stays mounted, offline or not.
  let showBootOverlay = $derived(mg30Store.appState === "booting");

  // The header badge owns connection state; the activity strip below owns
  // messages, so nothing has to be squeezed into one truncated line.
  let connectionLabel = $derived(
    mg30Store.connection === "connected"
      ? MG30_MESSAGES.connected
      : mg30Store.connection === "searching"
        ? MG30_MESSAGES.searching
        : MG30_MESSAGES.disconnected,
  );

  let activity = $derived(mg30Store.activity);

  // A running device operation always shows progress, even before it has
  // raised a message of its own.
  let notice = $derived(
    activity ?? (isLoading ? { kind: "info" as const, text: MG30_MESSAGES.working, at: 0 } : null),
  );

  let appVersion = $state("");
  let isCheckingUpdates = $state(false);

  onMount(() => {
    void mg30Store.init().catch(() => undefined);

    void currentAppVersion().then((version) => {
      appVersion = version;
    });

    // Quiet on launch: only speak up when a newer release exists.
    void checkForUpdates().then((result) => {
      if (result.status === "available") {
        mg30Store.notify("info", result.message);
      }
    });
  });

  async function handleCheckUpdates() {
    if (isCheckingUpdates) return;
    isCheckingUpdates = true;

    try {
      const result = await checkForUpdates();
      const kind =
        result.status === "available"
          ? "info"
          : result.status === "up-to-date"
            ? "success"
            : result.status === "unconfigured"
              ? "info"
              : "warning";
      mg30Store.notify(kind, result.message);
    } finally {
      isCheckingUpdates = false;
    }
  }

  // Transient messages retire themselves; problems wait for the user.
  $effect(() => {
    const current = activity;
    if (!current) return;
    const delay = activityDismissDelay(current.kind, isLoading);
    if (delay === null) return;

    const timer = setTimeout(() => {
      if (mg30Store.activity?.at === current.at) {
        mg30Store.dismissActivity();
      }
    }, delay);
    return () => clearTimeout(timer);
  });
</script>

<div class="app-wrapper">
  {#if showBootOverlay}
    <div class="overlay">
      <div class="boot">
        <div class="boot-mark" aria-hidden="true"><span>MG</span><span>30</span></div>
        <p class="boot-title">NUX MG-30</p>
        <p class="boot-status">{connectionLabel}</p>
        <div class="boot-track" aria-hidden="true"><span></span></div>
        <p class="boot-hint">Connect the pedal over USB and switch it on.</p>
      </div>
    </div>
  {:else}
    <div class="container">
      <header class="fascia">
        <div class="brand">
          <div class="mark" aria-hidden="true">
            <span class="mark-mg">MG</span>
            <span class="mark-30">30</span>
          </div>
          <div class="title-stack">
            <h1>{title}</h1>
            <div class="title-meta">
              <span class="eyebrow">Tone workbench</span>
              <span class="meta-separator" aria-hidden="true">·</span>
              <button
                type="button"
                class="version-btn"
                aria-label={appVersion ? `v${appVersion} — check for updates` : "Check for updates"}
                title="Check for updates"
                data-testid="version-button"
                disabled={isCheckingUpdates}
                onclick={handleCheckUpdates}
              >
                {isCheckingUpdates ? "CHECKING" : appVersion ? `v${appVersion}` : "UPDATES"}
              </button>
            </div>
          </div>
        </div>
        <div class="header-right">
          <nav class="nav-switch" aria-label="Sections">
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === "/"}
              onclick={() => goto(resolve("/"))}
            >
              JSON Loader
            </button>
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === "/ai-loader"}
              onclick={() => goto(resolve("/ai-loader"))}
            >
              AI Loader
            </button>
          </nav>
          <div
            class="status-badge"
            data-testid="device-status"
            class:connected={mg30Store.isConnected}
            title={connectionLabel}
          >
            <span class="led" class:led--on={mg30Store.isConnected} aria-hidden="true"></span>
            <span class="status-text">{connectionLabel}</span>
          </div>
        </div>
      </header>
      <main class="content-body">
        {#if mg30Store.connection === "disconnected"}
          <div class="device-banner" data-testid="offline-banner" role="status">
            <span class="led led--amber" aria-hidden="true"></span>
            <span class="device-banner-text">
              <strong>MG-30 not connected.</strong>
              Plug the pedal in over USB — it is picked up automatically. You can keep editing, saving,
              importing and exporting patches meanwhile.
            </span>
          </div>
        {/if}
        {#if notice}
          <div
            class="status-notice"
            data-testid="activity-notice"
            class:status-notice--success={notice.kind === "success"}
            class:status-notice--warning={notice.kind === "warning"}
            class:status-notice--error={notice.kind === "error"}
            role="status"
            aria-live="polite"
          >
            <span
              class="led status-notice-led"
              class:led--on={notice.kind === "success"}
              class:led--amber={notice.kind === "warning" || notice.kind === "info"}
              class:led--danger={notice.kind === "error"}
              aria-hidden="true"
            ></span>
            <span class="status-notice-text">{notice.text}</span>
            {#if notice.actionLabel && notice.action}
              <button
                type="button"
                class="btn btn--small status-notice-cancel"
                data-testid="notice-action"
                onclick={() => mg30Store.runActivityAction()}
              >
                {notice.actionLabel}
              </button>
            {/if}
            {#if mg30Store.activeOperation}
              <button
                type="button"
                class="btn btn--small status-notice-cancel"
                title={`Stop ${mg30Store.activeOperation.label.toLowerCase()}`}
                onclick={() => mg30Store.cancelActiveOperation()}
              >
                CANCEL
              </button>
            {:else if !isLoading}
              <button
                type="button"
                class="status-notice-close"
                aria-label="Dismiss message"
                title="Dismiss"
                onclick={() => mg30Store.dismissActivity()}
              >
                ✕
              </button>
            {/if}
            {#if isLoading}
              <span class="status-notice-progress" aria-hidden="true"></span>
            {/if}
          </div>
        {/if}
        {@render content()}
      </main>
      {#if footer}
        <footer>
          {@render footer()}
        </footer>
      {/if}
    </div>
  {/if}
</div>

<style>
  .app-wrapper {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background:
      radial-gradient(1100px 300px at 50% -180px, rgb(229 160 60 / 5%), transparent 72%),
      var(--base);
  }

  /* ---------- boot ---------- */
  .overlay {
    flex: 1;
    display: grid;
    place-items: center;
    background: radial-gradient(700px 400px at 50% 40%, #131718, transparent 70%), var(--void);
  }
  .boot {
    width: min(320px, 80vw);
    text-align: center;
  }
  .boot-mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    width: 54px;
    height: 54px;
    margin: 0 auto 20px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-2);
    background: linear-gradient(#1b2022, #121516);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 6%),
      0 10px 24px rgb(0 0 0 / 55%);
    font-family: var(--font-ui);
    line-height: 1;
    color: var(--amber);
  }
  .boot-mark span:first-child {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .boot-mark span:last-child {
    font-size: 8px;
    letter-spacing: 0.3em;
    text-indent: 0.3em;
    color: var(--ink-3);
  }
  .boot-title {
    margin: 0;
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: var(--ink);
  }
  .boot-status {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--ink-2);
  }
  .boot-track {
    position: relative;
    height: 2px;
    margin: 20px auto 0;
    width: 100%;
    background: #1a1e20;
    border-radius: 2px;
    overflow: hidden;
  }
  .boot-track span {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: 38%;
    border-radius: 2px;
    background: linear-gradient(90deg, transparent, var(--amber), transparent);
    animation: scan 1.4s ease-in-out infinite;
  }
  @keyframes scan {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(320%);
    }
  }
  .boot-hint {
    margin: 14px 0 0;
    font-size: 11px;
    color: var(--ink-3);
  }

  /* ---------- shell ---------- */
  .container {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .fascia {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    flex-shrink: 0;
    height: 58px;
    padding: 0 clamp(16px, 2.2vw, 30px);
    background: linear-gradient(#191d1f, #111415);
    border-bottom: 1px solid #05060700;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 5%),
      0 1px 0 #000,
      0 8px 18px rgb(0 0 0 / 28%);
    position: relative;
    z-index: 5;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    width: 34px;
    height: 34px;
    flex: none;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-1);
    background: linear-gradient(#1e2325, #141819);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 6%);
    font-family: var(--font-ui);
    line-height: 1;
    color: var(--amber);
  }
  .mark-mg {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .mark-30 {
    font-size: 7px;
    letter-spacing: 0.26em;
    text-indent: 0.26em;
    color: var(--ink-3);
  }
  .title-stack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  h1 {
    margin: 0;
    font-family: var(--font-ui);
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.1em;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title-stack .eyebrow {
    font-size: 9px;
    letter-spacing: 0.2em;
  }
  .title-meta {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }
  .meta-separator {
    font-size: 9px;
    color: var(--ink-3);
  }
  .version-btn {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-mono);
    font-size: 9px;
    letter-spacing: 0.06em;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--line-strong);
    text-underline-offset: 2px;
    transition: color 0.12s ease;
  }
  .version-btn:hover:enabled {
    color: var(--ink-2);
    text-decoration-color: var(--amber-edge);
  }
  .version-btn:disabled {
    opacity: 0.6;
    cursor: progress;
  }
  .header-right {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .nav-switch {
    display: flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: var(--panel-lo);
    box-shadow: inset 0 1px 3px rgb(0 0 0 / 55%);
  }
  .nav-link {
    position: relative;
    height: 24px;
    padding: 0 12px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-ui);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      color 0.12s ease,
      background 0.12s ease;
  }
  .nav-link:hover {
    color: var(--ink-2);
  }
  .nav-link.active {
    color: var(--ink);
    background: linear-gradient(#242b2e, #1b2022);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 7%),
      0 1px 2px rgb(0 0 0 / 50%);
  }
  .nav-link.active::after {
    content: "";
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 2px;
    height: 1.5px;
    border-radius: 2px;
    background: var(--amber);
    box-shadow: 0 0 6px rgb(229 160 60 / 45%);
  }
  .status-badge {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 26px;
    flex: none;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: var(--panel-lo);
    box-shadow: inset 0 1px 3px rgb(0 0 0 / 55%);
    color: var(--ink-2);
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .status-text {
    white-space: nowrap;
  }
  .status-badge.connected {
    color: var(--ink);
    border-color: #2b3a33;
  }

  /* Activity strip: the full message, wrapped, never clipped */
  .status-notice {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: flex-start;
    gap: 9px;
    flex-shrink: 0;
    margin-bottom: 11px;
    padding: 7px 4px 7px 10px;
    border: 1px solid var(--line);
    border-left: 2px solid var(--amber-lo);
    border-radius: var(--r-1);
    background: linear-gradient(#171b1d, #121516);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.45;
  }
  .status-notice-progress {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 40%;
    height: 2px;
    background: linear-gradient(90deg, transparent, rgb(229 160 60 / 60%), transparent);
    animation: notice-scan 1.2s ease-in-out infinite;
  }
  @keyframes notice-scan {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(280%);
    }
  }

  /* Offline banner: the shell stays usable without a pedal */
  .device-banner {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    flex-shrink: 0;
    margin-bottom: 11px;
    padding: 7px 10px;
    border: 1px solid rgb(229 160 60 / 22%);
    border-left: 2px solid var(--amber);
    border-radius: var(--r-1);
    background: linear-gradient(rgb(229 160 60 / 7%), rgb(229 160 60 / 2%));
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.45;
  }
  .device-banner .led {
    margin-top: 5px;
  }
  .device-banner-text {
    flex: 1;
    min-width: 0;
  }
  .device-banner-text strong {
    color: var(--ink);
    font-weight: 600;
  }
  .status-notice-led {
    margin-top: 5px;
  }
  .status-notice-cancel {
    flex: none;
    height: 22px;
    margin-top: -1px;
    padding: 0 9px;
    font-size: 9px;
  }
  .status-notice-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    padding-top: 1px;
  }
  .status-notice-close {
    flex: none;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    margin-top: -1px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--r-1);
    background: transparent;
    color: var(--ink-3);
    font-size: 10px;
    line-height: 1;
    cursor: pointer;
    transition:
      color 0.12s ease,
      background 0.12s ease,
      border-color 0.12s ease;
  }
  .status-notice-close:hover {
    color: var(--ink);
    background: var(--panel-hi);
    border-color: var(--line);
  }
  .status-notice--success {
    border-left-color: var(--led-on);
  }
  .status-notice--warning {
    border-left-color: var(--amber);
  }
  .status-notice--error {
    border-left-color: var(--danger);
  }

  /* ---------- content ---------- */
  .content-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    width: 100%;
    max-width: 1400px;
    margin-inline: auto;
    padding: 14px clamp(16px, 2.2vw, 30px) 0;
  }
  footer {
    flex-shrink: 0;
    width: 100%;
    max-width: 1400px;
    margin-inline: auto;
    padding: 12px clamp(16px, 2.2vw, 30px) 15px;
    border-top: 1px solid var(--line-soft);
    margin-top: 12px;
    background: linear-gradient(rgb(255 255 255 / 1.5%), transparent);
  }
</style>
