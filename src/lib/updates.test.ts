import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getVersion: vi.fn(),
  check: vi.fn(),
}));

vi.mock("@tauri-apps/api/app", () => ({ getVersion: mocks.getVersion }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: mocks.check }));

import { checkForUpdates, currentAppVersion } from "./updates";

describe("update checks", () => {
  beforeEach(() => {
    mocks.getVersion.mockReset();
    mocks.check.mockReset();
  });

  it("reports the running version, or nothing without the bridge", async () => {
    mocks.getVersion.mockResolvedValue("1.2.3");
    await expect(currentAppVersion()).resolves.toBe("1.2.3");

    mocks.getVersion.mockRejectedValue(new Error("no bridge"));
    await expect(currentAppVersion()).resolves.toBe("");
  });

  it("reports when the app is current", async () => {
    mocks.check.mockResolvedValue(null);

    await expect(checkForUpdates()).resolves.toEqual({
      status: "up-to-date",
      message: "You are running the latest version.",
    });
  });

  it("reports an available version", async () => {
    mocks.check.mockResolvedValue({ version: "1.1.0" });

    await expect(checkForUpdates()).resolves.toMatchObject({
      status: "available",
      version: "1.1.0",
    });
  });

  it("explains an unconfigured updater", async () => {
    for (const detail of [
      "No updater endpoints configured",
      "Updater does not have any endpoints set.",
      "invalid public key",
    ]) {
      mocks.check.mockRejectedValue(new Error(detail));

      await expect(checkForUpdates()).resolves.toEqual({
        status: "unconfigured",
        message: "Update checks are not configured for this build.",
      });
    }
  });

  it("surfaces other failures", async () => {
    mocks.check.mockRejectedValue(new Error("network unreachable"));

    await expect(checkForUpdates()).resolves.toEqual({
      status: "unavailable",
      message: "Could not check for updates: network unreachable",
    });
  });
});
