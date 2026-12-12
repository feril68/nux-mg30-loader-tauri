// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { isExternalLink, openExternalLink } from "./links";

describe("external links", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined);
    vi.spyOn(window, "open").mockImplementation(() => null);
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
    vi.restoreAllMocks();
  });

  it("accepts http and https links only", () => {
    expect(isExternalLink("https://aistudio.google.com/app/apikey")).toBe(true);
    expect(isExternalLink("http://127.0.0.1:11434")).toBe(true);
    expect(isExternalLink("  https://example.com/docs ")).toBe(true);

    expect(isExternalLink("javascript:alert(1)")).toBe(false);
    expect(isExternalLink("file:///C:/Windows/System32/cmd.exe")).toBe(false);
    expect(isExternalLink("data:text/html,hello")).toBe(false);
    expect(isExternalLink("mailto:someone@example.com")).toBe(false);
    expect(isExternalLink("/relative/path")).toBe(false);
    expect(isExternalLink("https://exa mple.com")).toBe(false);
    expect(isExternalLink("")).toBe(false);
    expect(isExternalLink(null)).toBe(false);
  });

  it("hands the link to the native opener when the bridge is present", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: { invoke: invokeMock },
    });

    await openExternalLink("  https://example.com/docs  ");

    expect(invokeMock).toHaveBeenCalledWith("open_external_link", {
      url: "https://example.com/docs",
    });
    expect(window.open).not.toHaveBeenCalled();
  });

  it("falls back to a browser tab without the bridge", async () => {
    await openExternalLink("https://example.com/docs");

    expect(invokeMock).not.toHaveBeenCalled();
    expect(window.open).toHaveBeenCalledWith(
      "https://example.com/docs",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("refuses unsafe links before touching the opener", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: { invoke: invokeMock },
    });

    await expect(openExternalLink("file:///C:/Windows/System32/cmd.exe")).rejects.toThrow(
      "Only http and https links",
    );
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
