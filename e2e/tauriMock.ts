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
            case "get_chat_reasoning_template":
              return "Tone for {song name} by {artist name}, on {instrument name}. {additional information}";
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
