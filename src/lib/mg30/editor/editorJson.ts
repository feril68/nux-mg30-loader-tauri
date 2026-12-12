import {
  formatValidationIssuesForDisplay,
  getMG30ValidationIssues,
} from "$lib/mg30/mg30JsonValidation";
import type { MG30FullConfig } from "$lib/mg30/types/mg30";

export type EditorJsonLevel = "error" | "warning" | null;

export interface EditorJsonState {
  message: string | null;
  level: EditorJsonLevel;
  parsedConfig: MG30FullConfig | null;
}

/**
 * Single place that turns editor text into "valid configuration or a message".
 * Pure, so the loader controller only has to derive from it.
 */
export function evaluateEditorJson(text: string): EditorJsonState {
  const source = text.trim();
  if (!source) {
    return {
      message: "JSON is empty. Paste or type a valid MG-30 config to enable loading.",
      level: "error",
      parsedConfig: null,
    };
  }

  try {
    const parsed = JSON.parse(source) as unknown;
    const issues = getMG30ValidationIssues(parsed);
    if (issues.length > 0) {
      return {
        message: `JSON is valid, but MG-30 config has issues: ${formatValidationIssuesForDisplay(issues)}.`,
        level: "warning",
        parsedConfig: null,
      };
    }
    return {
      message: null,
      level: null,
      parsedConfig: parsed as MG30FullConfig,
    };
  } catch {
    return {
      message: "Invalid JSON format. Continue editing until this warning disappears.",
      level: "error",
      parsedConfig: null,
    };
  }
}
