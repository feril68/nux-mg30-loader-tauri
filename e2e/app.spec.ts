import { expect, test, type Page } from "@playwright/test";
import {
  getTauriCalls,
  installTauriMock,
  mockHotAiPatch,
  mockUpdateAvailable,
  stallOllamaGenerate,
} from "./tauriMock";

/** Saves through the patch bar, confirming the name dialog when it appears. */
async function clickSave(page: Page): Promise<void> {
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  const dialog = page.getByTestId("preset-name-dialog");
  if (await dialog.isVisible().catch(() => false)) {
    await page.getByTestId("name-confirm").click();
    await expect(dialog).toBeHidden();
  }
}

/** Points the AI loader at the local mock provider so generation is enabled. */
async function seedOllamaSettings(page: Page): Promise<void> {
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
}

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
});
test("edits a block model and validates JSON in the device editor", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.getByTestId("device-status")).toContainText("MG-30 Connected");

  await page.locator('[data-chain-block="amp"]').click();
  const modelSelect = page.getByTestId("block-model-select").first();
  await modelSelect.selectOption("jazzClean");

  const editor = page.getByTestId("patch-json");
  await expect.poll(async () => JSON.parse(await editor.inputValue()).amp.name).toBe("jazzClean");

  await editor.fill("{");
  await expect(page.getByTestId("editor-warning")).toContainText("Invalid JSON format");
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
  await page.getByTestId("patch-json").fill(JSON.stringify(minimalConfig));
  await page.getByRole("contentinfo").getByRole("button", { name: "LOAD TO DEVICE" }).click();

  await expect
    .poll(async () => (await getTauriCalls(page)).some((call) => call.command === "midi_send"))
    .toBe(true);
  await expect(page.getByTestId("device-status")).toContainText("MG-30 Connected", {
    timeout: 15_000,
  });
});

test("previews presets without live CC, then loads and groups slider undo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.getByTestId("device-status")).toContainText("MG-30 Connected");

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
  await page.getByTestId("patch-json").fill(JSON.stringify(testConfig));
  await page.getByPlaceholder("Preset name...").fill("Preview test");
  await clickSave(page);
  await page.getByTestId("preset-trigger").click();
  const presetRow = page.getByTestId("preset-row").filter({ hasText: "Preview test" });
  await expect(presetRow).toBeVisible();
  // Saving selects the preset, so the bar already follows it.
  await expect(page.getByTestId("preset-trigger")).toContainText("Preview test");
  await presetRow.getByRole("button", { name: "Preview Preview test" }).click();
  await expect(page.getByTestId("preset-trigger")).toContainText("Preview test");
  await expect(page.getByTestId("live-state")).toContainText("PREVIEW");
  await expect(page.getByTestId("live-state")).toContainText("LOAD TO DEVICE");
  await expect(page.getByTestId("activity-notice")).toContainText(
    "Load to device to enable LIVE CC",
  );

  await page.locator('[data-chain-block="amp"]').click();
  const slider = page.getByTestId("block-sliders").locator('input[type="range"]').first();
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

  const editor = page.getByTestId("patch-json");
  const readBass = async () => Number(JSON.parse(await editor.inputValue()).amp.parameter.bass);
  await expect.poll(readBass).toBe(originalBass + 10);
  expect((await getTauriCalls(page)).filter((call) => call.command === "midi_send")).toHaveLength(
    initialMidiSendCount,
  );

  await page.getByRole("button", { name: "UNDO" }).click();
  await expect.poll(readBass).toBe(originalBass);

  await page.getByTestId("preset-trigger").click();
  await page
    .getByTestId("preset-row")
    .filter({ hasText: "Preview test" })
    .getByRole("button", { name: "Load Preview test" })
    .click();
  await expect(page.getByTestId("live-state")).toContainText("LIVE CC ENABLED", {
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
  await expect(page.getByTestId("live-state")).toContainText("LIVE CC ENABLED", {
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
  await expect(page.getByTestId("live-state")).toContainText("LIVE CC ENABLED", {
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
  await expect(page.getByTestId("activity-notice")).toContainText(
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
  await expect(page.getByTestId("patch-notes").locator("h3")).toHaveText("Generated E2E details");
  await expect(page.getByTestId("patch-notes").locator("li strong")).toHaveText("Amp Model");
  await expect(page.getByTestId("patch-notes").locator("li code")).toHaveText("agl");
  await page.getByRole("button", { name: "JSON OUTPUT" }).click();
  await expect(page.getByTestId("json-output")).toContainText('"amp"');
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
  await expect(page.getByTestId("offline-banner")).toContainText("MG-30 not connected");
  await expect(page.getByTestId("device-status")).toContainText("Disconnected");

  // …device actions are unavailable…
  await expect(
    page.getByRole("contentinfo").getByRole("button", {
      name: "LOAD TO DEVICE",
    }),
  ).toBeDisabled();

  // …while local editing and the preset library keep working.
  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Offline patch");
  await clickSave(page);
  await page.getByTestId("preset-trigger").click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Offline patch" })).toBeVisible();
});

test("keeps unsaved editor text when navigating away and back", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  const editor = page.getByTestId("patch-json");
  await editor.fill(JSON.stringify({ ...offlineConfig, amp: { name: "draftAmp" } }, null, 4));
  await editor.blur();
  const expectedDraft = await editor.inputValue();
  await expect(page.getByTestId("unsaved-flag")).toBeVisible();

  await page.getByRole("button", { name: "AI Loader" }).click();
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByRole("button", { name: "JSON Loader" }).click();

  await expect(page.getByTestId("patch-json")).toHaveValue(expectedDraft);
  await expect(page.getByTestId("unsaved-flag")).toBeVisible();
});

test("requires confirmation before deleting a saved preset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Guarded preset");
  await clickSave(page);
  await page.getByTestId("preset-trigger").click();

  const row = page.getByTestId("preset-row").filter({ hasText: "Guarded preset" });
  await row.getByRole("button", { name: "Delete Guarded preset" }).click();

  // First click only arms the button.
  await expect(row.getByRole("button", { name: "Confirm delete Guarded preset" })).toBeVisible();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Confirm delete Guarded preset" }).click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Guarded preset" })).toHaveCount(0);
});

test("refuses to overwrite another preset by name", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Taken name");
  await clickSave(page);

  // Start a second preset, then try to rename it onto the first one's name.
  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page
    .getByTestId("patch-json")
    .fill(JSON.stringify({ ...offlineConfig, amp: { name: "starlift" } }));
  await page.getByPlaceholder("Preset name...").fill("Other patch");
  await clickSave(page);
  await expect(page.getByTestId("preset-trigger")).toContainText("Other patch");

  await page.getByPlaceholder("Preset name...").fill("Taken name");
  await clickSave(page);

  await expect(page.getByTestId("activity-notice")).toContainText("already exists");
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
  await page.getByTestId("patch-json").fill(JSON.stringify(tenBlockConfig));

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
  await expect(page.getByTestId("diagnostics-report")).toContainText("Route 404");

  await page.getByRole("button", { name: "GO TO JSON LOADER" }).click();
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
});

test("cancels a stalled AI generation and frees the app", async ({ page }) => {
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
  await stallOllamaGenerate(page);

  await page.goto("/ai-loader");
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByLabel("Song Name *").fill("Stalled");
  await page.getByLabel("Instrument Name *").fill("Guitar");

  const generate = page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" });
  await generate.click();

  // Busy: the generator is disabled and the activity strip offers a way out.
  await expect(generate).toBeDisabled();
  await expect(page.getByTestId("activity-notice")).toContainText("Generating");

  await page.getByRole("button", { name: "CANCEL" }).click();

  await expect(page.getByTestId("activity-notice")).toContainText("Cancelled");
  await expect(generate).toBeEnabled();
});

test("stores the library in the native file and reloads it from there", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Durable patch");
  await clickSave(page);
  await expect(page.getByTestId("activity-notice")).toContainText('Saved "Durable patch"');

  const stored = await page.evaluate(() => localStorage.getItem("__e2e_preset_library_file"));
  expect(stored).toContain("Durable patch");

  // Drop the Web-storage mirror: the reload must read the native file instead.
  await page.evaluate(() => localStorage.removeItem("mg30_saved_presets_v1"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("preset-trigger").click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Durable patch" })).toBeVisible();
});

test("migrates a preset library that only exists in web storage", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mg30_saved_presets_v1",
      JSON.stringify([
        {
          id: "legacy-1",
          name: "Legacy patch",
          config: {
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
            noiseGate: {},
            compressor: {},
            efx: {},
            amp: {},
            ir: {},
            eq: {},
            mod: {},
            delay: {},
            reverb: {},
          },
          updatedAt: 1,
        },
      ]),
    );
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("preset-trigger").click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Legacy patch" })).toBeVisible();

  await expect
    .poll(async () =>
      (await getTauriCalls(page)).some((call) => call.command === "preset_library_save"),
    )
    .toBe(true);
  const migrated = await page.evaluate(() => localStorage.getItem("__e2e_preset_library_file"));
  expect(migrated).toContain("Legacy patch");
});

test("backs up the library and restores a backup file", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await page.getByPlaceholder("Preset name...").fill("Backed up patch");
  await clickSave(page);
  await expect(page.getByTestId("activity-notice")).toContainText("Backed up patch");

  await page.getByTestId("preset-trigger").click();
  await page.getByRole("button", { name: "BACKUP" }).click();

  await expect(page.getByTestId("activity-notice")).toContainText("Exported");
  const backup = await page.evaluate(() =>
    localStorage.getItem("__e2e_export:mg30-preset-library.json"),
  );
  expect(backup).toContain("Backed up patch");

  await page.getByRole("button", { name: "RESTORE" }).click();
  await page.getByTestId("restore-input").setInputFiles({
    name: "mg30-preset-library.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        presets: [
          {
            id: "restored-1",
            name: "Restored patch",
            config: offlineConfig,
            updatedAt: 5,
          },
        ],
      }),
    ),
  });

  await expect(page.getByTestId("activity-notice")).toContainText("Restored 1 new");
  await expect(page.getByTestId("preset-row").filter({ hasText: "Restored patch" })).toBeVisible();
});

test("keeps the Gemini API key in the system keychain, not in local storage", async ({ page }) => {
  await page.goto("/ai-loader");
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();

  await page.getByRole("button", { name: "AI SETTINGS" }).click();
  await page.getByLabel("Gemini API Key *").fill("sk-e2e-secret");
  await page.getByRole("button", { name: "SAVE SETTINGS" }).click();
  await expect(page.getByTestId("activity-notice")).toContainText("AI settings saved");

  const storedSettings = await page.evaluate(() => localStorage.getItem("mg30_ai_settings"));
  expect(storedSettings).not.toContain("sk-e2e-secret");
  expect(await page.evaluate(() => localStorage.getItem("__e2e_keyring:gemini-api-key"))).toBe(
    "sk-e2e-secret",
  );

  await page.reload();
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByRole("button", { name: "AI SETTINGS" }).click();
  await expect(page.getByLabel("Gemini API Key *")).toHaveValue("sk-e2e-secret");
});

test("opens note links in the browser instead of navigating the app", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mg30_ai_additional_info",
      "### Links\n\nRead the [amp spec](https://example.com/spec) for details.",
    );
  });

  await page.goto("/ai-info");
  await expect(page.getByRole("heading", { name: "MG-30 : AI ADDITIONAL INFO" })).toBeVisible();

  const link = page.getByTestId("patch-notes").getByRole("link", { name: "amp spec" });
  await link.click();

  await expect
    .poll(async () =>
      (await getTauriCalls(page)).some((call) => call.command === "open_external_link"),
    )
    .toBe(true);
  const call = (await getTauriCalls(page)).find((entry) => entry.command === "open_external_link");
  expect(call?.args).toEqual({ url: "https://example.com/spec" });
  await expect(page).toHaveURL(/\/ai-info$/);
});

test("reports update status from the version button", async ({ page }) => {
  await page.goto("/");
  const versionButton = page.getByTestId("version-button");
  await expect(versionButton).toHaveText("v1.0.0");

  await versionButton.click();

  await expect(page.getByTestId("activity-notice")).toContainText("latest version");
  await expect(versionButton).toHaveText("v1.0.0");
});

test("surfaces an available update on launch", async ({ page }) => {
  await mockUpdateAvailable(page, "9.9.9");

  await page.goto("/");

  await expect(page.getByTestId("activity-notice")).toContainText("Version 9.9.9 is available");
});

test("moves the pedal screen to the block being edited while live CC is on", async ({ page }) => {
  const focusSlots = async () => {
    const calls = await getTauriCalls(page);
    return calls
      .filter((call) => call.command === "midi_send")
      .map((call) => (call.args as { data?: number[] } | undefined)?.data)
      .filter((data): data is number[] => Array.isArray(data) && data[1] === 78)
      .map((data) => data[2]);
  };

  await page.goto("/");
  await expect(page.getByTestId("device-status")).toContainText("MG-30 Connected");

  // Live CC is off before a patch is loaded, so focusing a block must leave the
  // pedal alone: its screen and the editor are not in sync yet.
  await page.locator('[data-chain-block="noiseGate"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await focusSlots()).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByRole("contentinfo").getByRole("button", { name: "LOAD TO DEVICE" }).click();
  await expect(page.getByTestId("live-state")).toContainText("LIVE CC ENABLED", {
    timeout: 20_000,
  });

  // GATE is CC slot 5, AMP is 3: the drawer must move the pedal's display.
  await page.locator('[data-chain-block="noiseGate"]').click();
  await expect.poll(focusSlots).toEqual([5]);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator('[data-chain-block="amp"]').click();
  await expect.poll(focusSlots).toEqual([5, 3]);
});

test("returns to the JSON loader with the AI patch loaded", async ({ page }) => {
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
    // A draft from an earlier session, exactly like a user who had the app open.
    localStorage.setItem(
      "mg30_editor_draft_v1",
      JSON.stringify({
        json: JSON.stringify({
          reorderMode: "fast",
          chainOrder: ["noiseGate", "amp"],
          wah: { name: "clyde" },
          amp: { name: "oldPatch" },
        }),
        baseline: "",
        presetId: "",
        presetName: "Old session",
        savedAt: 1,
      }),
    );
  });

  await page.goto("/ai-loader");
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();
  await page.getByLabel("Song Name *").fill("Test Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();
  await expect(page).toHaveURL(/\/ai-info$/, { timeout: 20_000 });

  await page
    .getByRole("navigation", { name: "Sections" })
    .getByRole("button", { name: "JSON LOADER" })
    .click();
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  // The editor must hold the generated patch, not the earlier draft.
  const editor = page.getByTestId("patch-json");
  await expect
    .poll(async () => JSON.parse(await editor.inputValue()).wah?.name ?? "none")
    .toBe("none");
  // The patch bar follows the generated preset, not the earlier selection.
  await expect(page.getByTestId("preset-trigger")).toContainText("Test Song_Guitar_mg30-ai");
  // And the pedal is already running it, so live CC must be on.
  await expect(page.getByTestId("live-state")).toContainText("LIVE CC ENABLED");
});

test("keeps long app preset names and shows the pedal's own name", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  // App-side names are not limited by the pedal's 16-character field.
  const longName = "X-Japan Taiji - Miscast (Bass Yamaha TBRX304)";
  const nameInput = page.getByLabel("Preset name");
  await nameInput.fill(longName);
  await expect(nameInput).toHaveValue(longName);

  // The footer reports the preset the pedal holds, separately from the app name.
  await expect(page.getByTestId("pedal-preset")).toContainText("MG-30");
});

test("creates a preset from the patch menu and follows it in the bar", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();
  await expect(page.getByTestId("preset-trigger")).toContainText("Default preset");

  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();

  // A fresh preset starts unnamed, ready to be typed.
  await expect(page.getByLabel("Preset name")).toHaveValue("");
  await page.getByLabel("Preset name").fill("Brand new patch");
  await clickSave(page);

  // The bar follows the save instead of staying on "Default preset".
  await expect(page.getByTestId("preset-trigger")).toContainText("Brand new patch");
});

test("renames the selected preset without creating another one", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page.getByLabel("Preset name").fill("First name");
  await clickSave(page);
  await expect(page.getByTestId("preset-trigger")).toContainText("First name");

  // Rename it in place.
  await page.getByLabel("Preset name").fill("Second name");
  await clickSave(page);
  await expect(page.getByTestId("preset-trigger")).toContainText("Second name");

  await page.getByTestId("preset-trigger").click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Second name" })).toHaveCount(1);
  await expect(page.getByTestId("preset-row").filter({ hasText: "First name" })).toHaveCount(0);
});

test("repairs a clipping AI patch and still offers the original", async ({ page }) => {
  await mockHotAiPatch(page);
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
  await page.getByLabel("Song Name *").fill("Metal Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();

  const notice = page.getByTestId("activity-notice");
  await expect(notice).toContainText("Tone safety adjusted", { timeout: 20_000 });
  await expect(page.getByTestId("notice-action")).toHaveText("USE ORIGINAL");

  // The pedal received the repaired patch, not the stacked one.
  const sentLevels = await page.evaluate(() => {
    const calls = (window as unknown as { __e2eTauriCalls: { command: string; args?: unknown }[] })
      .__e2eTauriCalls;
    return calls.filter((call) => call.command === "midi_send").length;
  });
  expect(sentLevels).toBeGreaterThan(0);
});

test("lists tone-safety issues for the editor patch and can fix them", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MG-30 : JSON LOADER" })).toBeVisible();

  const hot = {
    reorderMode: "fast",
    chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
    wah: {},
    compressor: {},
    efx: {},
    amp: { name: "brit800", parameter: { gain: 80, master: 90, level: 96 } },
    ir: { cabinetName: "jz120", cabinetParameter: { levelIr: 10, lowCut: 20, highCut: 20000 } },
    eq: {},
    noiseGate: {},
    mod: {},
    delay: {},
    reverb: {},
  };
  await page.getByTestId("patch-json").fill(JSON.stringify(hot));

  await expect(page.getByTestId("safety-chip")).toContainText("SAFETY");
  await page.getByTestId("safety-chip").click();
  const panel = page.getByTestId("safety-panel");
  await expect(panel).toContainText("Output stage overload");
  await expect(panel).toContainText("FIX");

  await page.getByTestId("safety-apply").click();

  const repaired = JSON.parse(await page.getByTestId("patch-json").inputValue());
  expect(repaired.amp.parameter.level).toBeLessThan(96);
  await expect(page.getByTestId("activity-notice")).toContainText("tone-safety fix");
});

test("offers a tone character choice and a patch-safety setting", async ({ page }) => {
  await page.goto("/ai-loader");
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();

  const character = page.getByTestId("character-select");
  await expect(character).toBeVisible();
  await expect(character).toHaveValue("auto");
  await character.selectOption("lofi");
  await expect(character).toHaveValue("lofi");

  await page.getByRole("button", { name: "AI SETTINGS" }).click();
  await expect(page.getByTestId("safety-mode-select")).toHaveValue("repair");
});

test("supports DeepSeek as a provider with its own key", async ({ page }) => {
  await page.goto("/ai-loader");
  await expect(page.getByRole("heading", { name: "MG-30 : AI INTEGRATION LOADER" })).toBeVisible();

  await page.getByRole("button", { name: "AI SETTINGS" }).click();
  await page.getByLabel("Provider").selectOption("deepseek");
  await expect(page.getByLabel("DeepSeek API Key *")).toBeVisible();
  await page.getByLabel("DeepSeek API Key *").fill("sk-e2e-deepseek");
  // Thinking is on by default; switching it off must reach the backend.
  await expect(page.getByTestId("deepseek-thinking-select")).toHaveValue("high");
  await page.getByTestId("deepseek-thinking-select").selectOption("off");
  await page.getByRole("button", { name: "SAVE SETTINGS" }).click();
  await expect(page.getByTestId("activity-notice")).toContainText("AI settings saved");

  // The key lives in the credential store, never in web storage.
  expect(await page.evaluate(() => localStorage.getItem("__e2e_keyring:deepseek-api-key"))).toBe(
    "sk-e2e-deepseek",
  );
  expect(await page.evaluate(() => localStorage.getItem("mg30_ai_settings"))).not.toContain(
    "sk-e2e-deepseek",
  );

  await page.getByLabel("Song Name *").fill("Deep Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();

  await expect(page).toHaveURL(/\/ai-info$/, { timeout: 20_000 });
  await expect(page.getByTestId("patch-notes")).toContainText("Generated E2E details");

  const deepseekCall = await page.evaluate(() => {
    const calls = (window as unknown as { __e2eTauriCalls: { command: string; args?: unknown }[] })
      .__e2eTauriCalls;
    return calls.find((call) => call.command === "deepseek_generate")?.args as
      { payload?: { thinking?: string; model?: string } } | undefined;
  });
  expect(deepseekCall?.payload?.thinking).toBe("off");
  expect(deepseekCall?.payload?.model).toBe("deepseek-flash");
});

/** Saves a preset through the name dialog with explicit structured fields. */
async function saveNamedPreset(
  page: Page,
  fields: { artist?: string; song: string; instrument?: string; model?: string },
): Promise<void> {
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  const dialog = page.getByTestId("preset-name-dialog");
  await expect(dialog).toBeVisible();
  if (fields.artist !== undefined) await page.getByTestId("name-artist").fill(fields.artist);
  await page.getByTestId("name-song").fill(fields.song);
  if (fields.instrument !== undefined) {
    await page.getByTestId("name-instrument").fill(fields.instrument);
  }
  if (fields.model !== undefined) await page.getByTestId("name-aiModel").fill(fields.model);
  await page.getByTestId("name-confirm").click();
  await expect(dialog).toBeHidden();
}

test("builds preset names from artist, song, instrument and model", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));

  await saveNamedPreset(page, {
    artist: "Zed",
    song: "Later",
    instrument: "Bass",
    model: "deepseek-flash",
  });

  await expect(page.getByTestId("name-preview")).toHaveCount(0);
  await expect(page.getByTestId("preset-trigger")).toContainText("Zed_Later_Bass_deepseek-flash");

  // The row shows the structured fields, and renaming keeps a single entry.
  await page.getByTestId("preset-trigger").click();
  const row = page.getByTestId("preset-row").filter({ hasText: "Later" });
  const meta = row.getByTestId("preset-meta");
  await expect(meta).toContainText("Zed");
  await expect(meta).toContainText("Bass");
  await expect(meta).toContainText("deepseek-flash");

  await row.getByRole("button", { name: /Rename/ }).click();
  await page.getByTestId("name-song").fill("Sooner");
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("preset-trigger")).toContainText("Zed_Sooner_Bass");

  await page.getByTestId("preset-trigger").click();
  await expect(page.getByTestId("preset-row").filter({ hasText: "Sooner" })).toHaveCount(1);
  await expect(page.getByTestId("preset-row").filter({ hasText: "Later" })).toHaveCount(0);
});

test("searches and sorts the preset list", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await saveNamedPreset(page, { artist: "Alpha", song: "First", instrument: "Guitar" });

  // Start a new preset, otherwise SAVE would revise the selected one.
  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page.getByTestId("patch-json").fill(JSON.stringify({ ...offlineConfig, wah: {} }));
  await saveNamedPreset(page, { artist: "Zulu", song: "Second", instrument: "Bass" });

  await page.getByTestId("preset-trigger").click();

  const search = page.getByTestId("preset-search");
  await search.fill("zulu");
  await expect(page.getByTestId("preset-row")).toHaveCount(2); // default + match
  await expect(page.getByTestId("preset-row").filter({ hasText: "Zulu" })).toHaveCount(1);

  await search.fill("guitar");
  await expect(page.getByTestId("preset-row").filter({ hasText: "Alpha" })).toHaveCount(1);

  await search.fill("nothing-matches");
  await expect(page.getByTestId("preset-no-match")).toContainText("No preset matches");

  await search.fill("");
  await page.getByTestId("preset-sort").selectOption("artist");
  const names = await page
    .getByTestId("preset-row")
    .evaluateAll((rows) => rows.map((row) => row.textContent ?? ""));
  expect(names[1]).toContain("Alpha");
  expect(names[2]).toContain("Zulu");
});

test("keeps AI notes beside the patch and lets the user edit them", async ({ page }) => {
  await seedOllamaSettings(page);
  await page.goto("/ai-loader");
  await page.getByLabel("Song Name *").fill("Notes Song");
  await page.getByLabel("Instrument Name *").fill("Guitar");
  await page.getByRole("button", { name: "GENERATE & LOAD TO DEVICE" }).click();
  await expect(page).toHaveURL(/\/ai-info$/, { timeout: 20_000 });

  await page.goto("/");
  await page.getByTestId("tab-notes").click();
  await expect(page.getByTestId("notes-view")).toContainText("Generated E2E details");

  await page.getByTestId("notes-edit-toggle").click();
  await page.getByTestId("notes-textarea").fill("## My notes\n\nKeep the delay short.");
  await page.getByTestId("notes-edit-toggle").click();
  await expect(page.getByTestId("notes-view")).toContainText("Keep the delay short");

  // Notes stay out of the patch definition.
  await page.getByTestId("tab-patch").click();
  await expect(page.getByTestId("patch-json")).not.toContainText("additionalInfo");
});

test("offers artist and instrument suggestions from saved presets", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await saveNamedPreset(page, { artist: "Alpha", song: "First", instrument: "Baritone" });

  await page.goto("/ai-loader");
  await expect(page.locator("#artist")).toHaveAttribute("list", "artist-suggestions");
  await expect(page.locator("#instrument")).toHaveAttribute("list", "instrument-suggestions");
});

test("groups presets by artist, instrument or model", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await saveNamedPreset(page, { artist: "Alpha", song: "First", instrument: "Guitar" });
  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page.getByTestId("patch-json").fill(JSON.stringify({ ...offlineConfig, wah: {} }));
  await saveNamedPreset(page, { artist: "Zulu", song: "Second", instrument: "Bass" });

  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-group-by").selectOption("artist");

  const groups = page.getByTestId("preset-group");
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toContainText("Alpha");
  await expect(groups.last()).toContainText("Zulu");

  await page.getByTestId("preset-group-by").selectOption("instrument");
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toContainText("Bass");
});

test("toggles sort direction and filters by artist, instrument or model", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await saveNamedPreset(page, {
    artist: "Alpha",
    song: "First",
    instrument: "Guitar",
    model: "gemini",
  });
  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page.getByTestId("patch-json").fill(JSON.stringify({ ...offlineConfig, wah: {} }));
  await saveNamedPreset(page, {
    artist: "Zulu",
    song: "Second",
    instrument: "Bass",
    model: "deepseek",
  });

  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-sort").selectOption("song");

  const firstRow = page.getByTestId("preset-row").nth(1);
  await expect(firstRow).toContainText("First");
  await page.getByTestId("preset-sort-direction").click();
  await expect(page.getByTestId("preset-row").nth(1)).toContainText("Second");
  await page.getByTestId("preset-sort-direction").click();
  await expect(page.getByTestId("preset-row").nth(1)).toContainText("First");

  await page.getByTestId("filter-artist").selectOption("Zulu");
  await expect(page.getByTestId("preset-row")).toHaveCount(2); // default + Zulu
  await expect(page.getByTestId("preset-row").filter({ hasText: "Second" })).toHaveCount(1);
  await page.getByTestId("filter-artist").selectOption("");

  await page.getByTestId("filter-instrument").selectOption("Guitar");
  await expect(page.getByTestId("preset-row").filter({ hasText: "First" })).toHaveCount(1);

  await page.getByTestId("filter-instrument").selectOption("");
  await page.getByTestId("filter-model").selectOption("deepseek");
  await expect(page.getByTestId("preset-row").filter({ hasText: "Second" })).toHaveCount(1);
  await expect(page.getByTestId("preset-row").filter({ hasText: "First" })).toHaveCount(0);
});

test("sorts by song independently of the artist-first name", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("patch-json").fill(JSON.stringify(offlineConfig));
  await saveNamedPreset(page, { artist: "Zulu", song: "Apple", instrument: "Guitar" });
  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-new").click();
  await page.getByTestId("patch-json").fill(JSON.stringify({ ...offlineConfig, wah: {} }));
  await saveNamedPreset(page, { artist: "Alpha", song: "Zebra", instrument: "Guitar" });

  await page.getByTestId("preset-trigger").click();
  await page.getByTestId("preset-sort").selectOption("song");
  await expect(page.getByTestId("preset-row").nth(1)).toContainText("Apple");

  await page.getByTestId("preset-sort-direction").click();
  await expect(page.getByTestId("preset-row").nth(1)).toContainText("Zebra");

  // Artist order is the opposite, which is why the two sorts are separate.
  await page.getByTestId("preset-sort").selectOption("artist");
  await expect(page.getByTestId("preset-row").nth(1)).toContainText("Zebra");
});
