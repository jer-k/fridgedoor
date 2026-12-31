import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 320, height: 568 } });

test("fits the full name and centers the checkmark on a wall display", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${workbenchURL}PopoverExample/people?bare`);
  await page.evaluate(() => document.documentElement.setAttribute("data-density", "wall"));
  await page.getByRole("button", { name: "Who’s shown" }).tap();

  const panel = page.getByRole("dialog", { name: "Who’s shown" });
  const name = panel.getByText("Ana Lucía Fernández-Oyelaran");
  await expect(name).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const lines = await name.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);

    return range.getClientRects().length;
  });

  expect(lines).toBe(1);

  const checkbox = panel.getByRole("checkbox", { name: /Ana Lucía/ });
  await expect(checkbox).toBeChecked();

  const insets = await checkbox.evaluate((node) => {
    const square = node.getBoundingClientRect();
    const mark = node.querySelector("svg")?.getBoundingClientRect();

    if (!mark) throw new Error("Missing checkmark");

    return [
      mark.left - square.left,
      square.right - mark.right,
      mark.top - square.top,
      square.bottom - mark.bottom,
    ];
  });

  for (const inset of insets) expect(inset).toBeCloseTo(4, 0);

  await name.tap();
  await expect(checkbox).not.toBeChecked();
});

const open = async (page: Page, kind: "dialog" | "sheet", host: string, trigger: string) => {
  await page.goto(`${workbenchURL}PopoverExample/${kind}?bare`);
  await page.getByRole("button", { name: host }).click();

  const outer = page.getByRole("dialog", { name: host });
  const button = outer.getByRole("button", { name: trigger });
  const panel = page.getByRole("dialog", { name: trigger });

  await button.click();
  await expect(panel).toBeVisible();

  return { outer, button, panel };
};

const pressBeside = async (page: Page, host: string, title: string) => {
  const panel = await page.getByRole("dialog", { name: title }).elementHandle();

  const point = await page.getByRole("dialog", { name: host }).evaluate((node, popup) => {
    const box = node.getBoundingClientRect();

    for (let y = box.top + 4; y < box.bottom; y += 8) {
      const x = box.left + 4;
      const hit = document.elementFromPoint(x, y);

      if (hit !== null && node.contains(hit) && !popup?.contains(hit) && !hit.closest("button"))
        return { x, y };
    }
  }, panel);

  if (point === undefined) throw new Error("The panel covers all of its host");

  await page.mouse.click(point.x, point.y);
};

const onScreen = (page: Page, name: string) =>
  expect
    .poll(() =>
      page.getByRole("dialog", { name }).evaluate((node) => {
        const box = node.getBoundingClientRect();
        const hit = (x: number, y: number) => node.contains(document.elementFromPoint(x, y));

        return (
          box.left >= 0 &&
          box.top >= 0 &&
          box.right <= window.innerWidth &&
          box.bottom <= window.innerHeight &&
          hit(box.left + box.width / 2, box.top + 8) &&
          hit(box.left + box.width / 2, box.bottom - 8)
        );
      }),
    )
    .toBe(true);

for (const { kind, host, trigger } of [
  { kind: "dialog", host: "Calendar view", trigger: "Who’s shown" },
  { kind: "sheet", host: "Week filters", trigger: "Who’s shown" },
] as const) {
  test(`stays on screen in a ${kind} and closes alone`, async ({ page }) => {
    const { outer, button, panel } = await open(page, kind, host, trigger);

    await onScreen(page, trigger);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(outer).toBeVisible();
    await expect(button).toBeFocused();

    await button.click();
    await expect(panel).toBeVisible();
    await pressBeside(page, host, trigger);
    await expect(panel).toBeHidden();
    await expect(outer).toBeVisible();

    await button.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(outer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(outer).toBeHidden();
  });
}
