import { getVersion } from "@tauri-apps/api/app";
import { check } from "@tauri-apps/plugin-updater";

export type UpdateStatus = "available" | "up-to-date" | "unconfigured" | "unavailable";

export interface UpdateCheckResult {
  status: UpdateStatus;
  version?: string;
  message: string;
}

/** The running app version, or an empty string outside the desktop app. */
export async function currentAppVersion(): Promise<string> {
  try {
    return await getVersion();
  } catch {
    return "";
  }
}

function looksUnconfigured(message: string): boolean {
  return /endpoint|not configured|no updater|updater is disabled|public key|pubkey/i.test(message);
}

/**
 * Asks the updater endpoint (when one is configured) whether a newer release
 * exists. Nothing is downloaded or installed here: the result is only reported.
 */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  try {
    const update = await check();

    if (!update) {
      return {
        status: "up-to-date",
        message: "You are running the latest version.",
      };
    }

    return {
      status: "available",
      version: update.version,
      message: `Version ${update.version} is available. Download it from the project's releases page.`,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    if (looksUnconfigured(detail)) {
      return {
        status: "unconfigured",
        message: "Update checks are not configured for this build.",
      };
    }

    return {
      status: "unavailable",
      message: `Could not check for updates: ${detail}`,
    };
  }
}
