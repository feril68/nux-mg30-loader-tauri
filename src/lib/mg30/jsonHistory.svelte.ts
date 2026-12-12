const MAX_HISTORY = 50;

export function createJsonHistory(
  initialJson: string,
  initialBaseline: string = initialJson,
) {
  let jsonText = $state(initialJson);
  let baselineJson = $state(initialBaseline);
  let undoStack = $state<string[]>([]);
  let redoStack = $state<string[]>([]);
  let lastCommittedJson = initialJson;

  const canUndo = $derived(undoStack.length > 0);
  const canRedo = $derived(redoStack.length > 0);
  const isModifiedFromBaseline = $derived(jsonText !== baselineJson);

  function pushUndo(snapshot: string) {
    undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), snapshot];
    redoStack = [];
  }

  function setJsonWithHistory(nextJson: string) {
    if (nextJson === jsonText) return;
    pushUndo(jsonText);
    jsonText = nextJson;
    lastCommittedJson = nextJson;
  }

  function setNewPresetBaseline(nextJson: string) {
    baselineJson = nextJson;
    undoStack = [];
    redoStack = [];
    jsonText = nextJson;
    lastCommittedJson = nextJson;
  }

  function commitManualTextareaSnapshot() {
    if (jsonText !== lastCommittedJson) {
      pushUndo(lastCommittedJson);
      lastCommittedJson = jsonText;
    }
  }

  function undo() {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    undoStack = undoStack.slice(0, -1);
    redoStack = [...redoStack, jsonText];
    jsonText = previous;
    lastCommittedJson = previous;
  }

  function redo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    redoStack = redoStack.slice(0, -1);
    undoStack = [...undoStack, jsonText];
    jsonText = next;
    lastCommittedJson = next;
  }

  function resetToBaseline() {
    jsonText = baselineJson;
    lastCommittedJson = baselineJson;
    undoStack = [];
    redoStack = [];
  }

  return {
    get value() {
      return jsonText;
    },
    get baseline() {
      return baselineJson;
    },
    set value(next: string) {
      jsonText = next;
    },
    get canUndo() {
      return canUndo;
    },
    get canRedo() {
      return canRedo;
    },
    get isModifiedFromBaseline() {
      return isModifiedFromBaseline;
    },
    setJsonWithHistory,
    setNewPresetBaseline,
    commitManualTextareaSnapshot,
    undo,
    redo,
    resetToBaseline,
  };
}
