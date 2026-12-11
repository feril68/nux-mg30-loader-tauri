import { describe, expect, it } from "vitest";
import { createJsonHistory } from "$lib/mg30/jsonHistory.svelte";

describe("JSON editor history", () => {
  it("tracks manual snapshots and supports undo and redo", () => {
    const history = createJsonHistory("initial");
    history.value = "first edit";
    history.commitManualTextareaSnapshot();
    history.value = "second edit";
    history.commitManualTextareaSnapshot();

    expect(history.canUndo).toBe(true);
    history.undo();
    expect(history.value).toBe("first edit");
    history.redo();
    expect(history.value).toBe("second edit");
  });

  it("records programmatic changes and ignores identical values", () => {
    const history = createJsonHistory("initial");
    history.setJsonWithHistory("formatted");
    history.setJsonWithHistory("formatted");

    history.undo();
    expect(history.value).toBe("initial");
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  it("resets to a new baseline and clears undo/redo history", () => {
    const history = createJsonHistory("initial");
    history.setNewPresetBaseline("preset");
    history.setJsonWithHistory("edited preset");
    history.resetToBaseline();

    expect(history.value).toBe("preset");
    expect(history.isModifiedFromBaseline).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});
