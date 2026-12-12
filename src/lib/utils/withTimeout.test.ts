import { afterEach, describe, expect, it, vi } from "vitest";
import { TimeoutError, withTimeout } from "./withTimeout";

describe("withTimeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the value when the operation is faster than the deadline", async () => {
    await expect(withTimeout(Promise.resolve("done"), 1000, "too slow")).resolves.toBe("done");
  });

  it("propagates the original failure untouched", async () => {
    const boom = new Error("invoke failed");

    await expect(withTimeout(Promise.reject(boom), 1000, "too slow")).rejects.toBe(boom);
  });

  it("rejects with the given message once the deadline passes", async () => {
    vi.useFakeTimers();
    const never = new Promise<string>(() => {});

    const pending = withTimeout(never, 5000, "No answer from the MG-30");
    const assertion = expect(pending).rejects.toThrow(TimeoutError);
    await vi.advanceTimersByTimeAsync(5000);

    await assertion;
    await expect(pending).rejects.toThrow("No answer from the MG-30");
  });

  it("leaves no pending timer when the operation wins", async () => {
    vi.useFakeTimers();

    await withTimeout(Promise.resolve(1), 5000, "too slow");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no pending timer after a timeout", async () => {
    vi.useFakeTimers();

    const pending = withTimeout(new Promise(() => {}), 1000, "too slow");
    pending.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).rejects.toThrow("too slow");

    expect(vi.getTimerCount()).toBe(0);
  });
});
