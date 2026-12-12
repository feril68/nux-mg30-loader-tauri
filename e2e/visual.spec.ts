import { expect, test } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

/**
 * Visual regression for the two surfaces with the most custom styling.
 *
 * Screenshot baselines are rendering-platform specific (font rasterisation,
 * subpixel anti-aliasing), so they are captured and compared on Windows and
 * skipped elsewhere: CI keeps running the behaviour suite, and a developer gets
 * the pixel check locally. Refresh them with:
 *
 *   npx playwright test e2e/visual.spec.ts --update-snapshots
 */

const config = {
  reorderMode: "fast",
  chainOrder: ["noiseGate", "compressor", "efx", "amp", "ir", "eq", "mod", "delay", "reverb"],
  wah: {},
  noiseGate: { isSwap: false, name: "gate" },
  compressor: { isSwap: false, name: "kComp" },
  efx: { isSwap: true, name: "phaser" },
  amp: { isSwap: false, name: "starlift" },
  ir: { cabinetName: "jz120" },
  eq: { isSwap: false, name: "eq10" },
  mod: { isSwap: false, name: "tremolo" },
  delay: { isSwap: false, name: "analogDly" },
  reverb: { isSwap: false, name: "hall" },
};

test.use({ viewport: { width: 900, height: 670 }, deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
  test.skip(process.platform !== "win32", "Visual baselines are captured on Windows");
  await installTauriMock(page);
});

test("JSON loader matches its baseline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("device-status")).toBeVisible();

  const editor = page.getByTestId("patch-json");
  await editor.fill(JSON.stringify(config, null, 4));
  await editor.blur();
  await editor.evaluate((element) => {
    element.scrollTop = 0;
  });

  await expect(page).toHaveScreenshot("json-loader.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
  });
});

test("block drawer matches its baseline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("device-status")).toBeVisible();

  const editor = page.getByTestId("patch-json");
  await editor.fill(JSON.stringify(config, null, 4));
  await editor.blur();
  await editor.evaluate((element) => {
    element.scrollTop = 0;
  });

  await page.locator('[data-chain-block="amp"]').click();
  await expect(page.getByRole("dialog", { name: "AMP" })).toBeVisible();

  // Opening the drawer shrinks the editor; pin its scroll position so the
  // baseline does not depend on where the caret left it.
  await editor.evaluate((element) => {
    element.scrollTop = 0;
  });

  await expect(page).toHaveScreenshot("block-drawer.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
  });
});
