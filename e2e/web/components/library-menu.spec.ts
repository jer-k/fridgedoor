import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 320, height: 568 } });

test("opens 8px from its trigger, and a press in the gap only closes it", async ({ page }) => {
  await page.goto(`${workbenchURL}MenuExample/rows?bare`);
  const trigger = page.getByRole("button", { name: "More for Feed the cat" });
  const menu = page.getByRole("menu");

  await trigger.tap();
  await expect(menu).toBeVisible();

  const gap = async () => {
    const [button, popup] = [await trigger.boundingBox(), await menu.boundingBox()];

    return button === null || popup === null ? NaN : popup.y - (button.y + button.height);
  };

  await expect.poll(gap).toBeCloseTo(8, 0);

  const box = (await trigger.boundingBox())!;

  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 4);
  await expect(menu).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Sent: closed");
  await expect(page.locator("[aria-haspopup='menu'][aria-expanded='true']")).toHaveCount(0);
});

for (const scale of [100, 200]) {
  test(`wraps long choices beside the check at ${scale}% text`, async ({ page }) => {
    await page.goto(`${workbenchURL}MenuExample/mixed?bare`);
    await page.addStyleTag({ content: `html { font-size: ${scale}%; }` });
    await page.getByRole("button", { name: "More for Board" }).tap();
    await expect(page.getByRole("menu")).toBeVisible();

    const rows = page.getByRole("menuitemradio");

    await expect(rows).toHaveCount(3);

    for (const row of await rows.all()) {
      await row.tap({ trial: true });

      const fits = await row.evaluate((node) => {
        const [label, check] = [...node.children].slice(-2).map((each) => ({
          box: each.getBoundingClientRect(),
          overflows: each.scrollWidth > each.clientWidth + 1,
        }));

        const own = node.getBoundingClientRect();

        return (
          !label!.overflows &&
          label!.box.right <= check!.box.left &&
          check!.box.right <= own.right &&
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
  });
}
