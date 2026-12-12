import { invoke } from "@tauri-apps/api/core";

/** True for absolute http(s) URLs; mirrors the check the backend applies. */
export function isExternalLink(href: string | null | undefined): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;

  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function hasNativeBridge(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Opens a link in the user's browser. Links rendered from model output are
 * intercepted so the webview never navigates away from the app.
 */
export async function openExternalLink(href: string): Promise<void> {
  if (!isExternalLink(href)) {
    throw new Error("Only http and https links can be opened.");
  }

  if (!hasNativeBridge()) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }

  await invoke("open_external_link", { url: href.trim() });
}
