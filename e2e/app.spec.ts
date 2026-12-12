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

test("edits a block model and validates JSON in the device editor", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.locator(".status-badge")).toContainText("MG-30 Connected");

  await page.locator('[data-chain-block="amp"]').click();
  const modelSelect = page.locator(".drawer-model-select").first();
  await modelSelect.selectOption("jazzClean");

  const editor = page.locator(".json-area");
  await expect.poll(async () => JSON.parse(await editor.inputValue()).amp.name).toBe("jazzClean");

  await editor.fill("{");
  await expect(page.locator(".editor-warning")).toContainText("Invalid JSON format");
  await expect(
    page.getByRole("contentinfo").getByRole("button", {
      name: "LOAD TO DEVICE",
    }),
  ).toBeDisabled();
});

test("loads a valid editor configuration through the mocked MIDI bridge", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  const minimalConfig = {
    reorderMode: "fast",
    chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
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
  await page.getByRole("contentinfo").getByRole("button", { name: "LOAD TO DEVICE" }).click();

  await expect
    .poll(async () => (await getTauriCalls(page)).some((call) => call.command === "midi_send"))
    .toBe(true);
  await expect(page.locator(".status-badge")).toContainText("MG-30 Connected", {
    timeout: 15_000,
  });
});

test("previews presets without live CC, then loads and groups slider undo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.locator(".status-badge")).toContainText("MG-30 Connected");

  const testConfig = {
    reorderMode: "fast",
    chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
    wah: {},
    compressor: {},
    efx: {},
    amp: {
      name: "starlift",
      parameter: {
        bass: 50,
        middle: 65,
        mFreq: 65,
        treble: 72,
        contour: 35,
        volume: 75,
        level: 65,
      },
    },
    eq: {},
    noiseGate: {},
    mod: {},
    delay: {},
    reverb: {},
    ir: {},
  };
  await page.locator(".json-area").fill(JSON.stringify(testConfig));
  await page.getByPlaceholder("Preset name...").fill("Preview test");
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  await page.locator(".preset-dropdown-trigger").click();
  const presetRow = page.locator(".preset-menu-row").filter({ hasText: "Preview test" });
  await expect(presetRow).toBeVisible();
  await presetRow.click();
  await expect(page.locator(".preset-dropdown-trigger")).toContainText("Default preset");
  await presetRow.getByRole("button", { name: "Preview Preview test" }).click();
  await expect(page.locator(".preset-dropdown-trigger")).toContainText("Preview test");
  await expect(page.locator(".live-state")).toContainText("PREVIEW");
  await expect(page.locator(".live-state")).toContainText("LOAD TO DEVICE");
  await expect(page.locator(".status-notice")).toContainText("Load to device to enable LIVE CC");

  await page.locator('[data-chain-block="amp"]').click();
  const slider = page.locator('.sliders-grid input[type="range"]').first();
  const originalBass = Number(await slider.inputValue());
  const initialMidiSendCount = (await getTauriCalls(page)).filter(
    (call) => call.command === "midi_send",
  ).length;

  for (const value of [originalBass + 2, originalBass + 5, originalBass + 10]) {
    await slider.evaluate((element, nextValue) => {
      const input = element as HTMLInputElement;
      input.value = String(nextValue);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  }
  await slider.dispatchEvent("change");

  const editor = page.locator(".json-area");
  const readBass = async () => Number(JSON.parse(await editor.inputValue()).amp.parameter.bass);
  await expect.poll(readBass).toBe(originalBass + 10);
  expect((await getTauriCalls(page)).filter((call) => call.command === "midi_send")).toHaveLength(
    initialMidiSendCount,
  );

  await page.getByRole("button", { name: "UNDO" }).click();
  await expect.poll(readBass).toBe(originalBass);

  await page.locator(".preset-dropdown-trigger").click();
  await page
    .locator(".preset-menu-row")
    .filter({ hasText: "Preview test" })
    .getByRole("button", { name: "Load Preview test" })
    .click();
  await expect(page.locator(".live-state")).toContainText("LIVE CC ENABLED", {
    timeout: 20_000,
  });
  const loadedMidiSendCount = (await getTauriCalls(page)).filter(
    (call) => call.command === "midi_send",
  ).length;

  await slider.evaluate((element, nextValue) => {
    const input = element as HTMLInputElement;
    input.value = String(nextValue);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, originalBass + 1);
  await slider.dispatchEvent("change");
  await expect
    .poll(
      async () => (await getTauriCalls(page)).filter((call) => call.command === "midi_send").length,
    )
    .toBeGreaterThan(loadedMidiSendCount);

  const beforeUndoSendCount = (await getTauriCalls(page)).filter(
    (call) => call.command === "midi_send",
  ).length;
  await page.getByRole("button", { name: "UNDO" }).click();
  await expect(page.locator(".live-state")).toContainText("LIVE CC ENABLED", {
    timeout: 20_000,
  });
  await expect.poll(readBass).toBe(originalBass);
  await expect
    .poll(
      async () => (await getTauriCalls(page)).filter((call) => call.command === "midi_send").length,
    )
    .toBeGreaterThan(beforeUndoSendCount);

  const beforeRedoSendCount = (await getTauriCalls(page)).filter(
    (call) => call.command === "midi_send",
  ).length;
  await page.getByRole("button", { name: "REDO" }).click();
  await expect(page.locator(".live-state")).toContainText("LIVE CC ENABLED", {
    timeout: 20_000,
  });
  await expect.poll(readBass).toBe(originalBass + 1);
  await expect
    .poll(
      async () => (await getTauriCalls(page)).filter((call) => call.command === "midi_send").length,
    )
    .toBeGreaterThan(beforeRedoSendCount);

  const beforeResetSendCount = (await getTauriCalls(page)).filter(
    (call) => call.command === "midi_send",
  ).length;
  await page.getByRole("button", { name: "REVERT", exact: true }).click();
  await expect(page.locator(".status-notice")).toContainText(
    'Reloaded "Preview test" to the MG-30',
    { timeout: 20_000 },
  );
  expect(
    (await getTauriCalls(page)).filter((call) => call.command === "midi_send").length,
  ).toBeGreaterThan(beforeResetSendCount);
  await expect.poll(readBass).toBe(originalBass);
});

test("navigates to AI Loader and copies a web-chat prompt", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await page.getByRole("button", { name: "AI Loader" }).click();

  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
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
    (await getTauriCalls(page)).some((call) => call.command === "get_chat_reasoning_template"),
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
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByLabel("Song Name *").fill("Test Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();

  await expect(page).toHaveURL(/\/ai-info$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "MG-30 : AI ADDITIONAL INFO" })).toBeVisible();
  await expect(page.locator(".markdown-text h3")).toHaveText("Generated E2E details");
  await expect(page.locator(".markdown-text li strong")).toHaveText("Amp Model");
  await expect(page.locator(".markdown-text li code")).toHaveText("agl");
  await page.getByRole("button", { name: "JSON OUTPUT" }).click();
  await expect(page.locator(".json-text")).toContainText('"amp"');
});

const offlineConfig = {
  reorderMode: "fast",
  chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
  wah: {},
  noiseGate: {},
  compressor: {},
  efx: {},
  amp: { name: "jazzClean" },
  ir: {},
  eq: {},
  mod: {},
  delay: {},
  reverb: {},
};

test("stays usable when the pedal is not connected", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string) => {
          if (command === "midi_list") return { inputs: [], outputs: [] };
          throw new Error(`Unexpected Tauri command in e2e: ${command}`);
        },
      },
    });
  });

  await page.goto("/");

  // The shell renders instead of the boot overlay…
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.locator(".device-banner")).toContainText("MG-30 not connected");
  await expect(page.locator(".status-badge")).toContainText("Disconnected");

  // …device actions are unavailable…
  await expect(
    page.getByRole("contentinfo").getByRole("button", {
      name: "LOAD TO DEVICE",
    }),
  ).toBeDisabled();

  // …while local editing and the preset library keep working.
  await page.locator(".json-area").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Offline patch");
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  await page.locator(".preset-dropdown-trigger").click();
  await expect(page.locator(".preset-menu-row").filter({ hasText: "Offline patch" })).toBeVisible();
});

test("keeps unsaved editor text when navigating away and back", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  const editor = page.locator(".json-area");
  await editor.fill(JSON.stringify({ ...offlineConfig, amp: { name: "draftAmp" } }, null, 4));
  await editor.blur();
  const expectedDraft = await editor.inputValue();
  await expect(page.locator(".dirty-flag")).toBeVisible();

  await page.getByRole("button", { name: "AI Loader" }).click();
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByRole("button", { name: "JSON Loader" }).click();

  await expect(page.locator(".json-area")).toHaveValue(expectedDraft);
  await expect(page.locator(".dirty-flag")).toBeVisible();
});

test("requires confirmation before deleting a saved preset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.locator(".json-area").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Guarded preset");
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  await page.locator(".preset-dropdown-trigger").click();

  const row = page.locator(".preset-menu-row").filter({ hasText: "Guarded preset" });
  await row.getByRole("button", { name: "Delete Guarded preset" }).click();

  // First click only arms the button.
  await expect(row.getByRole("button", { name: "Confirm delete Guarded preset" })).toBeVisible();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Confirm delete Guarded preset" }).click();
  await expect(page.locator(".preset-menu-row").filter({ hasText: "Guarded preset" })).toHaveCount(
    0,
  );
});

test("refuses to overwrite another preset by name", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.locator(".json-area").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Taken name");
  await page.getByRole("button", { name: "SAVE", exact: true }).click();

  // A second, different patch tries to reuse the name while nothing is selected.
  await page
    .locator(".json-area")
    .fill(JSON.stringify({ ...offlineConfig, amp: { name: "starlift" } }));
  await page.getByPlaceholder("Preset name...").fill("Taken name");
  await page.getByRole("button", { name: "SAVE", exact: true }).click();

  await expect(page.locator(".status-notice")).toContainText("already exists");
});

test("keeps a ten-block signal chain in a single row", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  // A patch whose chainOrder includes the wah is valid and has ten blocks.
  const tenBlockConfig = {
    ...offlineConfig,
    chainOrder: [
      "wah",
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
  };
  await page.locator(".json-area").fill(JSON.stringify(tenBlockConfig));

  const pills = page.locator("[data-chain-block]");
  await expect(pills).toHaveCount(10);

  const rowTops = await pills.evaluateAll((elements) =>
    elements.map((element) => Math.round(element.getBoundingClientRect().top)),
  );
  expect(new Set(rowTops).size).toBe(1);
});

test("shows a recoverable error page for unknown routes", async ({ page }) => {
  await page.goto("/missing-route");

  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(page.locator(".diagnostics-body")).toContainText("Route 404");

  await page.getByRole("button", { name: "GO TO JSON LOADER" }).click();
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
});
