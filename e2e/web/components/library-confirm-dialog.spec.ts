import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const wallText = [
  { body: "1.375rem", caption: "1.125rem" },
  { body: "1.75rem", caption: "1.4375rem" },
] as const;

const setText = (page: Page, density: string, text: (typeof wallText)[number], root = "100%") =>
  page.evaluate(
    ({ density, text, root }) => {
      const { dataset, style } = document.documentElement;

      dataset["density"] = density;
      style.fontSize = root;

      if (density === "standard") return;

      style.setProperty("--fd-ui-text-body", text.body);
      style.setProperty("--fd-ui-text-caption", text.caption);
    },
    { density, text, root },
  );

test("widens on a wide wall screen, so its two buttons stay side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${workbenchURL}ConfirmDialogExample/delete?bare`);
  const opener = page.getByRole("button", { name: "Delete recipe" });

  await opener.waitFor();
  await opener.click();

  const dialog = page.getByRole("alertdialog");
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  const confirm = dialog.getByRole("button", { name: "Delete recipe" });
  const width = () => dialog.evaluate((node) => Number.parseFloat(getComputedStyle(node).width));
  const top = async (button: typeof cancel) => (await button.boundingBox())?.y ?? 0;

  await expect(dialog).not.toHaveAttribute("data-starting-style");

  for (const density of ["standard", "wall"]) {
    await setText(page, density, wallText[0]);
    expect(await width()).toBeCloseTo(448, 0);
    await setText(page, density, wallText[0], "200%");
    expect(await width()).toBeCloseTo(896, 0);
  }

  await setText(page, "wall", wallText[1]);
  expect(await width()).toBeCloseTo(570, 0);
  expect(await top(cancel)).toBeCloseTo(await top(confirm), 0);

  const left = (button: typeof cancel) =>
    button.evaluate((node) => node.getBoundingClientRect().left);

  expect(await left(confirm)).toBeLessThan(await left(cancel));
  await expect(cancel).toBeFocused();

  await page.goto(`${workbenchURL}ConfirmDialogExample/primary?bare`);
  await page.getByRole("button", { name: "Start a new week" }).click();
  await expect(cancel).toBeFocused();
  const start = dialog.getByRole("button", { name: "Start new week" });

  expect(await left(cancel)).toBeLessThan(await left(start));
});
