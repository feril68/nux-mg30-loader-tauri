/**
 * Small, dependency-free diagnostics ring buffer.
 *
 * The packaged app has no console to look at, so unexpected errors are kept in
 * local storage and can be copied from the error page. Diagnostics must never
 * break the app: every storage access is guarded.
 */

export type DiagnosticKind = "error" | "rejection" | "note";

export interface DiagnosticEntry {
  at: number;
  kind: DiagnosticKind;
  message: string;
  detail?: string;
}

const DIAGNOSTICS_KEY = "mg30_diagnostics_v1";
const DIAGNOSTICS_LIMIT = 25;
const MESSAGE_LIMIT = 500;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function truncate(value: string): string {
  return value.length > MESSAGE_LIMIT ? `${value.slice(0, MESSAGE_LIMIT)}…` : value;
}

function describeError(error: unknown): string | undefined {
  if (error === undefined || error === null) return undefined;
  if (error instanceof Error) {
    return truncate(error.stack ?? error.message);
  }
  try {
    return truncate(JSON.stringify(error));
  } catch {
    return truncate(String(error));
  }
}

export function loadDiagnostics(): DiagnosticEntry[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(DIAGNOSTICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is DiagnosticEntry => {
        if (!entry || typeof entry !== "object") return false;
        const candidate = entry as Partial<DiagnosticEntry>;
        return typeof candidate.at === "number" && typeof candidate.message === "string";
      })
      .slice(-DIAGNOSTICS_LIMIT);
  } catch {
    return [];
  }
}

export function recordDiagnostic(
  kind: DiagnosticKind,
  message: string,
  error?: unknown,
): DiagnosticEntry[] {
  const entry: DiagnosticEntry = {
    at: Date.now(),
    kind,
    message: truncate(message || "Unknown error"),
    detail: describeError(error),
  };
  const entries = [...loadDiagnostics(), entry].slice(-DIAGNOSTICS_LIMIT);

  if (canUseStorage()) {
    try {
      window.localStorage.setItem(DIAGNOSTICS_KEY, JSON.stringify(entries));
    } catch {
      /* storage full or unavailable: keep the app running */
    }
  }

  return entries;
}

export function clearDiagnostics(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(DIAGNOSTICS_KEY);
  } catch {
    /* nothing to clear */
  }
}

export function formatDiagnostics(entries: DiagnosticEntry[]): string {
  return entries
    .map((entry) => {
      const when = new Date(entry.at).toISOString();
      const detail = entry.detail ? `\n    ${entry.detail.replace(/\n/g, "\n    ")}` : "";
      return `[${when}] ${entry.kind}: ${entry.message}${detail}`;
    })
    .join("\n");
}
