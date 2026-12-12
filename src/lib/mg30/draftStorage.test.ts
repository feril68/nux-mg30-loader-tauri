// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { loadEditorDraft, saveEditorDraft } from "./draftStorage";

const DRAFT_KEY = "mg30_editor_draft_v1";

describe("editor draft storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("round-trips the editor text, baseline, and preset", () => {
    const saved = saveEditorDraft({
      json: '{"amp":{}}',
      baseline: '{"amp":{"name":"starlift"}}',
      presetId: "preset-1",
      presetName: "Test tone",
    });

    expect(saved).toBe(true);
    const draft = loadEditorDraft();
    expect(draft?.json).toBe('{"amp":{}}');
    expect(draft?.baseline).toBe('{"amp":{"name":"starlift"}}');
    expect(draft?.presetId).toBe("preset-1");
    expect(draft?.presetName).toBe("Test tone");
    expect(draft?.savedAt).toBeGreaterThan(0);
  });

  it("uses the draft text as its own baseline when none was stored", () => {
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ json: '{"amp":{}}', savedAt: 1 }),
    );

    expect(loadEditorDraft()).toMatchObject({
      json: '{"amp":{}}',
      baseline: '{"amp":{}}',
      presetId: "",
      presetName: "",
    });
  });

  it("discards corrupt and empty drafts", () => {
    window.localStorage.setItem(DRAFT_KEY, "{not json");
    expect(loadEditorDraft()).toBeNull();

    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ json: "   " }));
    expect(loadEditorDraft()).toBeNull();

    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({}));
    expect(loadEditorDraft()).toBeNull();
  });
});
