// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import {
  clearDiagnostics,
  formatDiagnostics,
  loadDiagnostics,
  recordDiagnostic,
} from "./diagnostics";

const KEY = "mg30_diagnostics_v1";

describe("diagnostics", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("records entries with message, kind and timestamp", () => {
    const entries = recordDiagnostic("error", "boom", new Error("kaput"));

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "error", message: "boom" });
    expect(entries[0].at).toBeGreaterThan(0);
    expect(entries[0].detail).toContain("kaput");
    expect(loadDiagnostics()).toHaveLength(1);
  });

  it("keeps only the most recent entries", () => {
    for (let index = 0; index < 30; index += 1) {
      recordDiagnostic("note", `entry ${index}`);
    }

    const entries = loadDiagnostics();

    expect(entries).toHaveLength(25);
    expect(entries[0].message).toBe("entry 5");
    expect(entries.at(-1)?.message).toBe("entry 29");
  });

  it("ignores corrupt or malformed storage", () => {
    window.localStorage.setItem(KEY, "{not json");
    expect(loadDiagnostics()).toEqual([]);

    window.localStorage.setItem(KEY, JSON.stringify([{ at: 1 }, null, 42]));
    expect(loadDiagnostics()).toEqual([]);
  });

  it("formats a readable report", () => {
    recordDiagnostic("rejection", "unhandled", new Error("nope"));
    const report = formatDiagnostics(loadDiagnostics());

    expect(report).toContain("rejection: unhandled");
    expect(report).toMatch(/^\[\d{4}-\d{2}-\d{2}T/);
  });

  it("clears the report", () => {
    recordDiagnostic("note", "something");
    clearDiagnostics();

    expect(loadDiagnostics()).toEqual([]);
  });
});
