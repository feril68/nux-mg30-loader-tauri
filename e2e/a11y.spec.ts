import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { installTauriMock } from "./tauriMock";

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
});

const pages = [
  { name: "JSON loader", path: "/" },
  { name: "AI loader", path: "/ai-loader" },
  { name: "AI info", path: "/ai-info" },
];

async function waitForShell(page: Page) {
  await expect(page.getByTestId("device-status")).toBeVisible();
}

for (const { name, path } of pages) {
  test(`${name} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await waitForShell(page);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const serious = results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => {
        const targets = violation.nodes
          .slice(0, 3)
          .map((node) => node.target.join(" "))
          .join(" | ");
        return `${violation.id} (${violation.impact}): ${violation.help} → ${targets}`;
      });

    expect(serious).toEqual([]);
  });
}

test("keyboard users can drive the preset list", async ({ page }) => {
  await page.goto("/");
  await waitForShell(page);

  const trigger = page.getByTestId("preset-trigger");
  await trigger.focus();
  await page.keyboard.press("Enter");

  await expect(page.getByTestId("preset-menu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview default preset" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Load default preset" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("preset-menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("keyboard users can open and close a block, and reorder the chain", async ({ page }) => {
  await page.goto("/");
  await waitForShell(page);

  const amp = page.locator('[data-chain-block="amp"]');
  await amp.focus();
  await expect(amp).toHaveAttribute("aria-pressed", "false");

  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "AMP" });
  await expect(dialog).toBeVisible();
  await expect(amp).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(amp).toBeFocused();

  // Arrow keys move the focused block; amp starts fourth, after efx.
  await amp.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("[data-chain-block]").nth(2)).toHaveAttribute(
    "data-chain-block",
    "amp",
  );
  await expect(amp).toBeFocused();
});
