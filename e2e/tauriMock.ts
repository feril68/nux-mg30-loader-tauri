import type { Page } from "@playwright/test";

/**
 * Simulates the Tauri bridge for browser tests: a connected MG-30, a recording
 * MIDI channel, a clipboard, and a canned Ollama response.
 */

export type TauriCall = { command: string; args?: Record<string, unknown> };

export async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: TauriCall[] = [];
    Object.defineProperty(window, "__e2eTauriCalls", {
      configurable: false,
      value: calls,
    });

    // The native preset file is simulated with a separate storage key so it can
    // survive a reload independently of the Web-storage mirror.
    const LIBRARY_FILE_KEY = "__e2e_preset_library_file";

    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
          calls.push({ command, args });
          switch (command) {
            case "midi_list":
              return { inputs: [], outputs: ["MG-30"] };
            case "midi_connect":
              return {
                connected: true,
                selectedOutput: "MG-30",
                inputs: [],
                outputs: ["MG-30"],
              };
            case "midi_send":
              return undefined;
            case "preset_library_load":
              return localStorage.getItem(LIBRARY_FILE_KEY);
            case "preset_library_save": {
              const content = (args as { content?: string } | undefined)?.content ?? "";
              localStorage.setItem(LIBRARY_FILE_KEY, content);
              return undefined;
            }
            case "secret_get": {
              const account = String((args as { account?: string } | undefined)?.account ?? "");
              return localStorage.getItem(`__e2e_keyring:${account}`);
            }
            case "secret_set": {
              const payload = args as { account?: string; value?: string } | undefined;
              localStorage.setItem(`__e2e_keyring:${payload?.account ?? ""}`, payload?.value ?? "");
              return undefined;
            }
            case "secret_delete": {
              const account = String((args as { account?: string } | undefined)?.account ?? "");
              localStorage.removeItem(`__e2e_keyring:${account}`);
              return undefined;
            }
            case "open_external_link":
              return undefined;
            case "plugin:app|version":
              return "1.0.0";
            case "plugin:updater|check":
              return null;
            case "save_preset_file": {
              const payload = args as { filename?: string; content?: string } | undefined;
              const path = `C:/Users/e2e/Downloads/${payload?.filename ?? "export.json"}`;
              localStorage.setItem(`__e2e_export:${payload?.filename}`, payload?.content ?? "");
              return path;
            }
            case "get_chat_reasoning_template":
              return "Tone for {song name} by {artist name}, on {instrument name}. {additional information}";
            case "deepseek_generate":
            case "ollama_generate":
              return {
                response: JSON.stringify({
                  reorderMode: "fast",
                  chainOrder: [
                    "noiseGate",
                    "compressor",
                    "efx",
                    "amp",
                    "ir",
                    "eq",
                    "mod",
                    "delay",
                    "reverb",
                  ],
                  wah: {},
                  compressor: {},
                  efx: {},
                  amp: {},
                  eq: {},
                  noiseGate: {},
                  mod: {},
                  delay: {},
                  reverb: {},
                  ir: {},
                  additionalInfo: "### Generated E2E details\\n- **Amp Model**: `agl`",
                }),
              };
            default:
              throw new Error(`Unexpected Tauri command in e2e: ${command}`);
          }
        },
      },
    });

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          Object.defineProperty(window, "__e2eClipboardText", {
            configurable: true,
            value,
          });
        },
      },
    });
  });
}

export async function getTauriCalls(page: Page): Promise<TauriCall[]> {
  return page.evaluate(
    () =>
      (
        window as Window & {
          __e2eTauriCalls?: TauriCall[];
        }
      ).__e2eTauriCalls ?? [],
  );
}

/**
 * Makes `ollama_generate` hang forever, like a provider that accepted the
 * connection and then went quiet. Must be registered after `installTauriMock`.
 */
export async function stallOllamaGenerate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const internals = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke: (command: string, args?: unknown) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (!internals) return;

    const original = internals.invoke.bind(internals);
    internals.invoke = async (command: string, args?: unknown) => {
      if (command === "ollama_generate") {
        return new Promise<never>(() => {
          /* never settles */
        });
      }
      return original(command, args);
    };
  });
}

/**
 * Makes the updater report a newer release. Must be registered after
 * `installTauriMock`.
 */
export async function mockUpdateAvailable(page: Page, version = "9.9.9"): Promise<void> {
  await page.addInitScript((nextVersion: string) => {
    const internals = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke: (command: string, args?: unknown) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (!internals) return;

    const original = internals.invoke.bind(internals);
    internals.invoke = async (command: string, args?: unknown) => {
      if (command === "plugin:updater|check") {
        return {
          rid: 1,
          currentVersion: "1.0.0",
          version: nextVersion,
          date: new Date().toISOString(),
          body: "Release notes",
          rawJson: "{}",
        };
      }
      return original(command, args);
    };
  }, version);
}

/**
 * Makes the AI provider return a patch with a stacked output stage, so the tone
 * safety path can be exercised. Must be registered after `installTauriMock`.
 */
export async function mockHotAiPatch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const internals = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke: (command: string, args?: unknown) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (!internals) return;

    const original = internals.invoke.bind(internals);
    internals.invoke = async (command: string, args?: unknown) => {
      if (command !== "ollama_generate") return original(command, args);
      return {
        response: JSON.stringify({
          reorderMode: "fast",
          chainOrder: [
            "noiseGate",
            "compressor",
            "efx",
            "amp",
            "ir",
            "eq",
            "mod",
            "delay",
            "reverb",
          ],
          wah: {},
          compressor: {
            name: "studioComp",
            parameter: { threshold: 20, ratio: 40, gain: 60, release: 40 },
          },
          efx: { name: "muffFuzz", parameter: {} },
          amp: { name: "brit800", parameter: { gain: 80, master: 90, level: 96 } },
          ir: {
            cabinetName: "jz120",
            cabinetParameter: { levelIr: 10, lowCut: 20, highCut: 20000 },
          },
          eq: {},
          noiseGate: {},
          mod: {},
          delay: {},
          reverb: {},
          additionalInfo: "### Hot patch\\n- **Amp Model**: `brit800`",
        }),
      };
    };
  });
}
