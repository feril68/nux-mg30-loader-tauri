import { describe, expect, it } from "vitest";
import {
  ACTIVITY_AUTO_DISMISS_MS,
  activityDismissDelay,
  isAutoDismissible,
} from "$lib/mg30/activity";

describe("activity dismiss policy", () => {
  it("lets confirmation and progress messages expire", () => {
    expect(activityDismissDelay("success", false)).toBe(ACTIVITY_AUTO_DISMISS_MS);
    expect(activityDismissDelay("info", false)).toBe(ACTIVITY_AUTO_DISMISS_MS);
  });

  it("keeps problems on screen until the user deals with them", () => {
    expect(activityDismissDelay("warning", false)).toBeNull();
    expect(activityDismissDelay("error", false)).toBeNull();
    expect(isAutoDismissible("error")).toBe(false);
  });

  it("never expires a message while the device is busy", () => {
    expect(activityDismissDelay("info", true)).toBeNull();
    expect(activityDismissDelay("success", true)).toBeNull();
  });
});
