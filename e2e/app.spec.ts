import { expect, test, type Page } from "@playwright/test";

type TauriCall = { command: string; args?: Record<string, unknown> };

async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: TauriCall[] = [];
    Object.defineProperty(window, "__e2eTauriCalls", {
      configurable: false,
      value: calls,
    });

    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (
          command: string,
          args?: Record<string, unknown>,
        ): Promise<unknown> => {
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
                  additionalInfo: "Generated E2E details",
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

async function getTauriCalls(page: Page): Promise<TauriCall[]> {
  return page.evaluate(
    () =>
      (
        window as Window & {
          __e2eTauriCalls?: TauriCall[];
        }
      ).__e2eTauriCalls ?? [],
  );
}

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
});

test("edits a block model and validates JSON in the device editor", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { name: "MG-30 : JSON LOADER" }),
  ).toBeVisible();
  await expect(page.locator(".status-badge")).toContainText("MG-30 Connected");

  await page.locator('[data-chain-block="amp"]').click();
  const modelSelect = page.locator(".drawer-model-select").first();
  await modelSelect.selectOption("jazzClean");

  const editor = page.locator(".json-area");
  await expect
    .poll(async () => JSON.parse(await editor.inputValue()).amp.name)
    .toBe("jazzClean");

  await editor.fill("{");
  await expect(page.locator(".editor-warning")).toContainText(
    "Invalid JSON format",
  );
  await expect(page.getByRole("button", { name: "LOAD TO DEVICE" })).toBeDisabled();
});

test("loads a valid editor configuration through the mocked MIDI bridge", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "MG-30 : JSON LOADER" }),
  ).toBeVisible();

  const minimalConfig = {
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
  };
  await page.locator(".json-area").fill(JSON.stringify(minimalConfig));
  await page.getByRole("button", { name: "LOAD TO DEVICE" }).click();

  await expect
    .poll(async () =>
      (await getTauriCalls(page)).some((call) => call.command === "midi_send"),
    )
    .toBe(true);
  await expect(page.locator(".status-badge")).toContainText("MG-30 Connected", {
    timeout: 15_000,
  });
});

test("navigates to AI Loader and copies a web-chat prompt", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "MG-30 : JSON LOADER" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "AI Loader" }).click();

  await expect(
    page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" }),
  ).toBeVisible();
  await page.getByLabel("Song Name *").fill("Song");
  await page.getByLabel("Artist Name").fill("Artist");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByLabel("Additional Info").fill("Warm clean tone");
  await page.getByRole("button", { name: "COPY PROMPT FOR WEB CHAT" }).click();

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as Window & {
              __e2eClipboardText?: string;
            }
          ).__e2eClipboardText,
      ),
    )
    .toBe("Tone for Song by Artist, on Guitar. Warm clean tone");

  expect(
    (await getTauriCalls(page)).some(
      (call) => call.command === "get_chat_reasoning_template",
    ),
  ).toBe(true);
});

test("opens AI info after generating and loading a patch", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mg30_ai_settings",
      JSON.stringify({
        provider: "ollama",
        geminiApiKey: "",
        geminiModel: "gemini-2.5-flash",
        ollamaModel: "mg30-ai",
      }),
    );
  });

  await page.goto("/ai-loader");
  await expect(
    page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" }),
  ).toBeVisible();
  await page.getByLabel("Song Name *").fill("Test Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();

  await expect(page).toHaveURL(/\/ai-info$/, { timeout: 20_000 });
  await expect(
    page.getByRole("heading", { name: "MG-30 : AI ADDITIONAL INFO" }),
  ).toBeVisible();
  await expect(page.locator(".markdown-text")).toContainText(
    "Generated E2E details",
  );
  await page.getByRole("button", { name: "JSON OUTPUT" }).click();
  await expect(page.locator(".json-text")).toContainText('"amp"');
});
