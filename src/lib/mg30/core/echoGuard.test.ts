import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isRecentEcho, recordOutboundCc, resetEchoGuard } from "$lib/mg30/core/echoGuard";

describe("echo guard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetEchoGuard();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recognises a value the app just wrote", () => {
    recordOutboundCc(11, 64);

    expect(isRecentEcho(11, 64)).toBe(true);
    // A different value is a real change, not an echo.
    expect(isRecentEcho(11, 65)).toBe(false);
    expect(isRecentEcho(12, 64)).toBe(false);
  });

  it("forgets writes once the echo window has passed", () => {
    recordOutboundCc(11, 64);

    vi.advanceTimersByTime(301);

    expect(isRecentEcho(11, 64)).toBe(false);
  });

  it("is reset between sessions", () => {
    recordOutboundCc(11, 64);
    resetEchoGuard();

    expect(isRecentEcho(11, 64)).toBe(false);
  });
});
