<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import MG30PageLayout from "$lib/components/MG30PageLayout.svelte";
  import { loadAdditionalInfo, loadGeneratedJsonOutput } from "$lib/ai/storage";
  import { renderMarkdown } from "$lib/ai/renderMarkdown";
  import { isExternalLink, openExternalLink } from "$lib/links";
  import { mg30Store } from "$lib/mg30/mg30State.svelte";

  let additionalInfo = $state("");
  let renderedAdditionalInfo = $state("");
  let generatedJsonOutput = $state("");
  let isJsonOutputOpen = $state(false);
  let copyStatus = $state("");

  onMount(() => {
    additionalInfo = loadAdditionalInfo();
    renderedAdditionalInfo = renderMarkdown(additionalInfo || "No additionalInfo found.");
    generatedJsonOutput = loadGeneratedJsonOutput();
  });

  // Notes are model output: a link must open in the user's browser instead of
  // navigating the app away from its own state. Delegating from the document
  // keeps the notes container non-interactive, and anchors already handle Enter.
  async function handleLinkClick(event: MouseEvent) {
    const anchor = (event.target as Element | null)?.closest?.("a");
    if (!anchor || !anchor.closest('[data-testid="patch-notes"]')) return;

    const href = anchor.getAttribute("href");
    if (!isExternalLink(href)) return;

    event.preventDefault();
    try {
      await openExternalLink(href as string);
    } catch (error) {
      mg30Store.notify(
        "error",
        `Could not open that link: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async function copyJsonOutput() {
    const content = generatedJsonOutput.trim();
    if (!content) {
      copyStatus = "No JSON to copy";
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      copyStatus = "Copied";
    } catch {
      copyStatus = "Copy failed";
    }
  }
</script>

<svelte:document onclick={handleLinkClick} />

<MG30PageLayout title="MG-30 : AI ADDITIONAL INFO">
  {#snippet content()}
    <div class="content-wrapper">
      <div class="doc">
        <div class="doc-head">
          <span class="eyebrow">Patch notes</span>
          <span class="doc-meta">Generated summary for the loaded patch</span>
        </div>
        {#if additionalInfo.trim()}
          <article
            class="markdown-text"
            data-testid="patch-notes"
            aria-label="AI additional information"
          >
            <!-- The markdown is rendered through DOMPurify in renderMarkdown(). -->
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html renderedAdditionalInfo}
          </article>
        {:else}
          <div class="markdown-text markdown-text--empty">
            <span class="empty-title">No patch notes yet</span>
            <span class="empty-hint">
              Generate a patch from the AI Loader and its summary will appear here.
            </span>
          </div>
        {/if}
      </div>
      <section class="json-section" class:is-open={isJsonOutputOpen}>
        <button
          type="button"
          class="json-header"
          aria-expanded={isJsonOutputOpen}
          onclick={() => (isJsonOutputOpen = !isJsonOutputOpen)}
        >
          <span class="json-title">JSON OUTPUT</span>
          <svg
            class="json-chevron"
            class:is-open={isJsonOutputOpen}
            viewBox="0 0 9 6"
            aria-hidden="true"
          >
            <path
              d="M1 1l3.5 3.5L8 1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        {#if isJsonOutputOpen}
          <div class="json-body">
            <div class="json-tools">
              <button type="button" class="btn btn--small" onclick={copyJsonOutput}>
                COPY JSON
              </button>
              <span class="copy-status">{copyStatus || "\u00A0"}</span>
            </div>
            <pre class="json-text" data-testid="json-output">{generatedJsonOutput ||
                "No JSON output found."}</pre>
          </div>
        {/if}
      </section>
    </div>
  {/snippet}

  {#snippet footer()}
    <div class="actions">
      <button type="button" class="btn nav-btn" onclick={() => goto(resolve("/ai-loader"))}>
        BACK TO AI LOADER
      </button>
      <button type="button" class="btn btn--primary nav-btn" onclick={() => goto(resolve("/"))}>
        GO TO JSON LOADER
      </button>
    </div>
  {/snippet}
</MG30PageLayout>

<style>
  .content-wrapper {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
    min-height: 0;
    width: 100%;
    max-width: 860px;
  }
  .doc {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
    min-height: 0;
  }
  .doc-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px;
  }
  .doc-meta {
    font-size: 10px;
    color: var(--ink-3);
  }
  .markdown-text {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 18px 22px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 3%);
    color: #cbc7bf;
    font-size: 13px;
    line-height: 1.7;
  }
  .markdown-text--empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    text-align: center;
  }
  .empty-title {
    font-family: var(--font-ui);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--ink-2);
  }
  .empty-hint {
    font-size: 12px;
    color: var(--ink-3);
    max-width: 34ch;
  }
  :global(.markdown-text > :first-child) {
    margin-top: 0;
  }
  :global(.markdown-text > :last-child) {
    margin-bottom: 0;
  }
  :global(.markdown-text h1),
  :global(.markdown-text h2),
  :global(.markdown-text h3),
  :global(.markdown-text h4) {
    font-family: var(--font-ui);
    font-weight: 600;
    color: var(--ink);
    letter-spacing: 0.02em;
    line-height: 1.25;
    margin: 1.4em 0 0.5em;
  }
  :global(.markdown-text h1) {
    font-size: 20px;
  }
  :global(.markdown-text h2) {
    font-size: 16px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line-soft);
  }
  :global(.markdown-text h3) {
    font-size: 13.5px;
    letter-spacing: 0.06em;
    text-transform: none;
  }
  :global(.markdown-text h3::before) {
    content: "";
    display: inline-block;
    width: 10px;
    height: 1px;
    margin: 0 8px 4px 0;
    background: var(--amber);
    vertical-align: middle;
  }
  :global(.markdown-text p) {
    margin: 0.65em 0;
  }
  :global(.markdown-text ul),
  :global(.markdown-text ol) {
    margin: 0.6em 0;
    padding-left: 1.35em;
  }
  :global(.markdown-text li) {
    margin: 0.32em 0;
  }
  :global(.markdown-text li::marker) {
    color: var(--amber-lo);
  }
  :global(.markdown-text strong) {
    color: #efeae0;
    font-weight: 600;
  }
  :global(.markdown-text em) {
    color: var(--ink-2);
  }
  :global(.markdown-text code) {
    padding: 1px 5px;
    border: 1px solid var(--line-soft);
    border-radius: var(--r-1);
    background: #0b0d0e;
    color: var(--amber);
    font-family: var(--font-mono);
    font-size: 0.9em;
  }
  :global(.markdown-text pre) {
    margin: 0.9em 0;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: #090b0c;
    overflow: auto;
  }
  :global(.markdown-text pre code) {
    padding: 0;
    border: 0;
    background: transparent;
    color: #c9cecc;
    font-size: 11.5px;
  }
  :global(.markdown-text blockquote) {
    margin: 0.9em 0;
    padding: 2px 0 2px 14px;
    border-left: 2px solid var(--amber-lo);
    color: var(--ink-2);
  }
  :global(.markdown-text a) {
    color: var(--amber);
    text-decoration-color: rgb(229 160 60 / 40%);
    text-underline-offset: 2px;
  }
  :global(.markdown-text hr) {
    border: 0;
    border-top: 1px solid var(--line-soft);
    margin: 1.2em 0;
  }
  :global(.markdown-text table) {
    border-collapse: collapse;
    width: 100%;
    font-size: 12px;
  }
  :global(.markdown-text th),
  :global(.markdown-text td) {
    border-bottom: 1px solid var(--line-soft);
    padding: 6px 10px;
    text-align: left;
  }
  :global(.markdown-text th) {
    font-family: var(--font-ui);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-size: 9.5px;
    color: var(--ink-3);
  }

  .json-section {
    flex-shrink: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-2);
    background: linear-gradient(var(--panel), #111415);
    overflow: hidden;
  }
  .json-section.is-open {
    border-color: #333a3e;
  }
  .json-header {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 38px;
    padding: 0 12px;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .json-header:hover {
    background: rgb(255 255 255 / 2%);
  }
  .json-title {
    font-family: var(--font-ui);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--ink-2);
  }
  .json-chevron {
    width: 9px;
    height: 6px;
    margin-left: auto;
    color: var(--ink-3);
    transition: transform 0.15s ease;
  }
  .json-chevron.is-open {
    transform: rotate(180deg);
    color: var(--amber);
  }
  .json-body {
    padding: 12px;
    border-top: 1px solid var(--line-soft);
  }
  .json-tools {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .json-text {
    margin: 10px 0 0;
    max-height: 190px;
    overflow: auto;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-1);
    background: #090b0c;
    color: #c9cecc;
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .copy-status {
    font-size: 11px;
    color: var(--ink-3);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
</style>
