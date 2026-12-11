<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import { mg30Store } from '$lib/mg30/mg30State.svelte'

  interface Props {
    title: string
    content: Snippet
    footer: Snippet
  }

  let { title, content, footer }: Props = $props()

  let isInitializingOrLoading = $derived(
    mg30Store.appState === 'initializing' || mg30Store.appState === 'loading'
  )

  onMount(() => {
    void mg30Store.init()
  })
</script>

<div class="app-wrapper">
  {#if isInitializingOrLoading}
    <div class="overlay">
      <div class="loader-content">
        <div class="spinner"></div>
        <p class="status-text">{mg30Store.status}</p>
        {#if mg30Store.appState === 'initializing'}
          <p class="sub-text">Please ensure your NUX MG-30 is connected via USB.</p>
        {/if}
      </div>
    </div>
  {:else}
    <div class="container">
      <header>
        <h1>{title}</h1>
        <div class="header-right">
          <nav class="nav-switch">
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === '/'}
              onclick={() => goto('/')}
            >
              JSON Loader
            </button>
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === '/ai-loader'}
              onclick={() => goto('/ai-loader')}
            >
              AI Loader
            </button>
          </nav>
          <div class="status-badge" class:connected={mg30Store.isConnected}>
            {mg30Store.status}
          </div>
        </div>
      </header>

      {@render content()}

      <footer>
        {@render footer()}
      </footer>
    </div>
  {/if}
</div>

<!-- Keep your exact <style> block from Step 6 unchanged -->

<div class="app-wrapper">
  {#if isInitializingOrLoading}
    <div class="overlay">
      <div class="loader-content">
        <div class="spinner"></div>
        <p class="status-text">{mg30Store.status}</p>
        {#if mg30Store.appState === 'initializing'}
          <p class="sub-text">Please ensure your NUX MG-30 is connected via USB.</p>
        {/if}
      </div>
    </div>
  {:else}
    <div class="container">
      <header>
        <h1>{title}</h1>
        <div class="header-right">
          <nav class="nav-switch">
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === '/'}
              onclick={() => goto('/')}
            >
              JSON Loader
            </button>
            <button
              type="button"
              class="nav-link"
              class:active={page.url.pathname === '/ai-loader'}
              onclick={() => goto('/ai-loader')}
            >
              AI Loader
            </button>
          </nav>
          <div class="status-badge" class:connected={mg30Store.isConnected}>
            {mg30Store.status}
          </div>
        </div>
      </header>

      {@render content()}

      <footer>
        {@render footer()}
      </footer>
    </div>
  {/if}
</div>

<style>
  :global(html),
  :global(body) {
    margin: 0 !important;
    padding: 0 !important;
    width: 900px;
    height: 670px;
    background-color: #121212;
    color: white;
    font-family: sans-serif;
    overflow: hidden !important;
  }
  .app-wrapper {
    width: 885px;
    height: 670px;
    background-color: #121212;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .overlay {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    background: radial-gradient(circle, #1a1a1a 0%, #000000 100%);
  }
  .loader-content {
    text-align: center;
  }
  .spinner {
    width: 50px;
    height: 50px;
    border: 5px solid #333;
    border-top: 5px solid #00ff9d;
    border-radius: 50%;
    animation: spin 1s linear infinite;
    margin: 0 auto 20px;
  }
  @keyframes spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
  }
  .container {
    display: flex;
    flex-direction: column;
    height: 95%;
    padding: 20px;
    box-sizing: border-box;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 15px;
  }
  .header-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .nav-switch {
    display: flex;
    gap: 8px;
  }
  .nav-link {
    background: #1e1e1e;
    color: #d4d4d4;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 5px 10px;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .nav-link.active {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  h1 {
    font-size: 1.2rem;
    letter-spacing: 2px;
    color: #00ff9d;
    margin: 0;
  }
  .status-badge {
    background: #1e1e1e;
    padding: 5px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    color: white;
    border: 1px solid #333;
  }
  .status-badge.connected {
    border-color: #00ff9d;
    color: #00ff9d;
  }
  .status-text {
    color: white;
    margin: 0;
  }
  .sub-text {
    color: #666;
    font-size: 0.8rem;
    margin-top: 10px;
  }
  footer {
    margin-top: 15px;
    text-align: right;
  }
</style>