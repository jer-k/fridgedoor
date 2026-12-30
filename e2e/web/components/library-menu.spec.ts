import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 320, height: 568 } });

test("opens one small gap from its trigger, and a press in the gap only closes it", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}MenuExample/rows?bare`);
  const trigger = page.getByRole("button", { name: "More for Feed the cat" });
  const menu = page.getByRole("menu");

  await trigger.tap();
  await expect(menu).toBeVisible();

  const gap = async () => {
    const [button, popup] = [await trigger.boundingBox(), await menu.boundingBox()];

    return button === null || popup === null ? NaN : popup.y - (button.y + button.height);
  };

  const row = page.getByRole("listitem").filter({ has: trigger });
  const spacing = await row.evaluate((element) => parseFloat(getComputedStyle(element).columnGap));
  expect(spacing).toBeGreaterThan(0);
  await expect.poll(gap).toBeCloseTo(spacing, 0);

  const box = (await trigger.boundingBox())!;

  await page.mouse.click(box.x + box.width / 2, box.y + box.height + spacing / 2);
  await expect(menu).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Sent: closed");
  await expect(page.locator("[aria-haspopup='menu'][aria-expanded='true']")).toHaveCount(0);
});

test("wraps long choices beside the check at 200% text", async ({ page }) => {
  await page.goto(`${workbenchURL}MenuExample/mixed?bare`);
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.getByRole("button", { name: "More for Board" }).tap();
  await expect(page.getByRole("menu")).toBeVisible();

  const rows = page.getByRole("menuitemradio");

  await expect(rows).toHaveCount(3);

  for (const row of await rows.all()) {
    await row.tap({ trial: true });

    const fits = await row.evaluate((node) => {
      const label = node.querySelector<HTMLElement>("[dir=auto]")!;
      const slot = node.querySelector<HTMLElement>("[aria-hidden=true]")!;
      const text = label.getBoundingClientRect();
      const icon = slot.getBoundingClientRect();
      const own = node.getBoundingClientRect();

      return (
        label.scrollWidth <= label.clientWidth + 1 &&
        slot.scrollWidth <= slot.clientWidth + 1 &&
        own.left <= icon.left &&
        icon.right <= text.left &&
        text.right <= own.right &&
        own.right <= window.innerWidth
      );
    });

    expect(fits).toBe(true);
  }

  const starts = await page
    .getByRole("menu")
    .locator("[data-menu-item] > span[dir='auto']")
    .evaluateAll((labels) => labels.map((label) => Math.round(label.getBoundingClientRect().x)));

  expect(new Set(starts).size).toBe(1);

  const longChoice = page.getByRole("menuitemradio", { name: /^Everything/ });
  const label = longChoice.getByText(/^Everything/);

  const lines = () =>
    label.evaluate((element) =>
      Math.round(
        element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight),
      ),
    );

  const before = await lines();

  expect(before).toBeLessThanOrEqual(5);
  await longChoice.tap();
  await page.getByRole("button", { name: "More for Board" }).tap();
  await expect(longChoice).toHaveAttribute("aria-checked", "true");
  expect(await lines()).toBe(before);
});
