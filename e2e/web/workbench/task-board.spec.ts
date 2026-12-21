import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("keeps the task board within a phone viewport and responds to touch", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/portrait-phone?bare`);

  await expect(page.getByRole("heading", { name: "Up for Grabs" })).toBeAttached();
  await expect(page.getByRole("button", { name: "Board view: By person" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const toggle = page.getByRole("button", { name: "Mark Brush teeth done for Ada" });
  const size = await toggle.boundingBox();
  expect(size?.width).toBeGreaterThanOrEqual(44);
  expect(size?.height).toBeGreaterThanOrEqual(44);

  await toggle.tap();
  await expect(page.getByRole("button", { name: "Undo Brush teeth for Ada" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: /^Board view:/ }).tap();
  await page.getByRole("menuitemradio", { name: "By time of day" }).tap();
  await expect(page.getByRole("heading", { name: "Morning" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark Brush teeth done for Max" })).toBeVisible();
});

test("gives wall boards larger targets and shows late and missed states", async ({ page }) => {
  await page.goto(`${workbenchURL}TaskBoardExample/wall?bare`);

  const toggle = page.getByRole("button", { name: "Mark Brush teeth done for Ada" });
  await expect(toggle).toBeVisible();

  const size = await toggle.boundingBox();
  expect(size?.width).toBeGreaterThanOrEqual(64);
  expect(size?.height).toBeGreaterThanOrEqual(64);

  await page.goto(`${workbenchURL}TaskBoardExample/late-and-missed?bare`);

  await expect(
    page.getByRole("listitem").filter({ hasText: "Laundry" }).getByText("Late"),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Stretch" }).getByText("Missed"),
  ).toBeVisible();
});

test("gives task titles and rings a full 44-pixel touch target", async ({ page }) => {
  await page.goto(`${workbenchURL}TaskBoardExample/by-person?bare`);

  const title = page.getByRole("button", { name: "Take out recycling", exact: true });
  const toggle = page.getByRole("button", { name: "Mark Brush teeth done for Ada", exact: true });

  for (const control of [toggle, title]) {
    await control.scrollIntoViewIfNeeded();
    expect(
      await control.evaluate((element) => {
        const rect = element.getBoundingClientRect();

        return [-21.5, 0, 21.5].every((dx) =>
          [-21.5, 0, 21.5].every((dy) =>
            element.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2 + dx,
                rect.y + rect.height / 2 + dy,
              ),
            ),
          ),
        );
      }),
    ).toBe(true);
  }
});

test("keeps the title clear of both task actions in a narrow app-shell column", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${workbenchURL}AppShellExample/board?bare`);

  const row = page.getByRole("listitem").filter({
    has: page.getByRole("button", { name: "Mark Brush teeth done for Ada", exact: true }),
  });

  const title = await row.getByRole("button", { name: "Brush teeth", exact: true }).boundingBox();

  const toggle = await row
    .getByRole("button", { name: "Mark Brush teeth done for Ada" })
    .boundingBox();

  const actions = await row
    .getByRole("button", { name: "Actions for Brush teeth for Ada" })
    .boundingBox();

  if (title === null || toggle === null || actions === null) {
    throw new Error("Expected the task title, completion and overflow controls");
  }

  expect(toggle.y).toBeCloseTo(title.y);
  expect(toggle.x - (title.x + title.width)).toBeGreaterThanOrEqual(4);
  expect(actions.y).toBeGreaterThanOrEqual(toggle.y + toggle.height);
});

test("touch reorders chores and auto-scrolls to move one across member columns on a phone", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/settled-and-draggable?bare`);

  const section = (name: string) =>
    page.locator("[data-task-section-id]").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });

  const ada = section("Ada");
  const sam = section("Sam");
  const grip = ada.getByRole("button", { name: "Reorder Brush teeth" });
  const target = ada.getByRole("listitem").filter({ hasText: "Put toys away" });
  const titles = ada.getByRole("button", { name: /^(Brush teeth|Put toys away|Set the table)$/ });
  await expect(titles).toHaveText(["Brush teeth", "Put toys away", "Set the table"]);

  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(1000));
  const session = await page.context().newCDPSession(page);
  let touching = false;

  const touch = async (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    point?: { x: number; y: number },
  ) => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point === undefined ? [] : [point],
    });
    touching = point !== undefined;
  };

  const pickup = async () => {
    const box = await grip.boundingBox();

    if (box === null) throw new Error("The reorder grip is missing");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await touch("touchStart", { x, y });
    await page.clock.runFor(200);

    return { x, y };
  };

  try {
    const { x } = await pickup();
    const box = await target.boundingBox();

    if (box === null) throw new Error("The target row is missing");
    await touch("touchMove", { x, y: box.y + box.height - 4 });
    await page.clock.runFor(32);
    await expect(target).toHaveAttribute("data-task-drop", "after");
    await touch("touchEnd");
    await page.clock.runFor(1100);
    await expect(titles).toHaveText(["Put toys away", "Brush teeth", "Set the table"]);
    await expect(grip).toBeEnabled();

    const { y } = await pickup();
    const pane = page.locator("[data-part=task-sections]");
    const bounds = await pane.boundingBox();

    if (bounds === null) throw new Error("The columns are missing");
    await touch("touchMove", { x: bounds.x + bounds.width - 4, y });
    await page.clock.runFor(400);
    const destination = await sam.boundingBox();

    if (destination === null) throw new Error("Sam’s column is missing");
    expect(await pane.evaluate((element) => element.scrollLeft)).toBeGreaterThan(350);
    expect(destination.x).toBeLessThan(bounds.x + bounds.width - 45);
    await touch("touchMove", {
      x: Math.min(destination.x + destination.width / 2, bounds.x + bounds.width - 45),
      y,
    });
    await page.clock.runFor(32);
    await expect(sam).toHaveAttribute("data-task-destination", "");
    await touch("touchEnd");
    await page.clock.runFor(32);
    await expect(sam.getByRole("button", { name: "Brush teeth", exact: true })).toBeVisible();
    await expect(ada.getByRole("button", { name: "Brush teeth", exact: true })).toHaveCount(0);
  } finally {
    if (touching) await touch("touchCancel");
    await session.detach();
  }
});

test("uses a keyboard grip and Actions menu to move tasks, and animates settled ordering", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/settled-and-draggable?bare`);

  const ada = page.locator("[data-task-section-id]").filter({
    has: page.getByRole("heading", { name: "Ada", exact: true }),
  });

  const titles = ada.getByRole("button", { name: /^(Brush teeth|Put toys away|Set the table)$/ });
  const grip = ada.getByRole("button", { name: "Reorder Put toys away" });
  await grip.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Picked up Put toys away" })).toHaveCount(
    1,
  );
  await grip.press("ArrowUp");
  await grip.press("Enter");
  await expect(titles).toHaveText(["Put toys away", "Brush teeth", "Set the table"]);
  await expect(grip).toBeEnabled();

  await page.getByRole("button", { name: "Actions for Put toys away for Ada" }).press("ArrowDown");
  const move = page.getByRole("menuitem", { name: "Move to Max" });
  await move.press("Enter");
  await expect(page.getByRole("button", { name: "Mark Put toys away done for Max" })).toBeVisible();

  await expect(titles).toHaveText(["Brush teeth", "Set the table"]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.getByRole("button", { name: "Mark Brush teeth done for Ada" }).tap();
  const undo = page.getByRole("button", { name: "Undo Brush teeth for Ada" });
  await expect(undo).toHaveAttribute("aria-pressed", "true");
  await expect(titles).toHaveText(["Brush teeth", "Set the table"]);
  await page.clock.runFor(180);
  await expect(titles).toHaveText(["Set the table", "Brush teeth"]);
  expect(await undo.evaluate((node) => node.closest("li")?.getAnimations().length)).toBe(1);
  await page.clock.runFor(1000);
  await undo.tap();
  await page.clock.runFor(180);
  await expect(titles).toHaveText(["Brush teeth", "Set the table"]);
});

test("keyboard dragging scrolls to a clipped member column on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${workbenchURL}TaskBoardExample/settled-and-draggable?bare`);

  const pane = page.locator("[data-part=task-sections]");
  const sam = pane.locator("[data-task-section-id='member:sam']");
  const grip = page.getByRole("button", { name: "Reorder Put toys away" });
  await grip.focus();
  await expect(sam).not.toBeInViewport();

  await page.keyboard.press("Enter");

  for (let step = 0; step < 6; step++) await page.keyboard.press("ArrowDown");
  await expect(sam).toHaveAttribute("data-task-destination", "");
  await expect(sam).toBeInViewport();
  expect(await pane.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(grip).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(sam.getByRole("button", { name: "Put toys away", exact: true })).toBeInViewport();
  await expect(page.locator("[data-part=task-announcement]")).toHaveText("Chore moved.");
});

for (const { width, colorScheme, wall } of [
  { width: 320, colorScheme: "light", wall: false },
  { width: 390, colorScheme: "dark", wall: true },
] as const) {
  test(`fits the Tasks tabs at ${width}px in ${colorScheme} mode`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await page.goto(`${workbenchURL}TaskBoardExample/${wall ? "wall" : "task-tabs"}?bare`);

    if (wall) {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "24px";
      });
    }

    const tabs = page.getByRole("tablist", { name: "Tasks" }).getByRole("tab");
    await expect(tabs).toHaveCount(3);

    for (const tab of await tabs.all()) {
      await expect(tab).toBeInViewport();
      const bounds = await tab.boundingBox();
      expect(bounds?.height).toBeGreaterThanOrEqual(wall ? 56 : 44);
      expect(await tab.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }

    if (!wall) {
      const list = page.getByRole("tablist", { name: "Tasks" });
      const last = await tabs.last().boundingBox();
      const box = await list.boundingBox();

      if (!last || !box) throw new Error("Missing tab row");
      expect(Math.abs(last.x + last.width - box.x - box.width)).toBeLessThan(1);
      const name = "School mornings and weekend household jobs";
      const view = page.getByRole("button", { name: `Board view: ${name}` });
      await view.press("Enter");
      await expect(page.getByRole("menuitemradio", { name })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.keyboard.press("Escape");
      await expect(view).toBeFocused();
    }

    await page.getByRole("tab", { name: "My routine" }).tap();
    const routine = page.getByRole("tabpanel", { name: "My routine" });
    await routine.getByRole("button", { name: "Ada" }).tap();
    await expect(routine.getByRole("region", { name: "Rewards progress" })).toBeVisible();

    await page.getByRole("tab", { name: "Streaks" }).tap();
    await expect(page.getByRole("tabpanel", { name: "Streaks" })).toContainText("Ada");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test("fits the Board menu beside the tabs on the tablet", async ({ page }) => {
  await page.setViewportSize({ width: 1179, height: 820 });
  await page.goto(`${workbenchURL}TaskBoardExample/editable?bare`);
  const list = page.getByRole("tablist", { name: "Tasks" });
  const menu = page.getByRole("button", { name: "Board view: By person" });
  await expect(menu).toBeVisible();
  await expect(list.getByRole("button")).toHaveCount(0);
  const row = await list.boundingBox();
  const picker = await menu.boundingBox();

  if (!picker || !row) throw new Error("Missing tab list or board menu");
  expect(picker.x).toBeGreaterThanOrEqual(row.x + row.width);
  expect(Math.abs(picker.y + picker.height - row.y - row.height)).toBeLessThan(1);
});

test("keeps each tab label intact at 200% text on a 320px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/task-tabs?bare`);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px";
  });
  const list = page.getByRole("tablist", { name: "Tasks" });
  await expect(list.getByRole("tab")).toHaveCount(3);

  for (const tab of await list.getByRole("tab").all()) {
    await expect(tab).toBeInViewport({ ratio: 0.99 });
    expect(
      await tab.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const bounds = element.getBoundingClientRect();
        const text = range.getBoundingClientRect();

        return (
          text.left >= bounds.left &&
          text.right <= bounds.right &&
          text.height < parseFloat(getComputedStyle(element).fontSize) * 1.6
        );
      }),
    ).toBe(true);
  }
});

test("keeps focus and manual activation when Tasks tabs stack and return to a row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/editable?bare`);
  const list = page.getByRole("tablist", { name: "Tasks" });
  const board = list.getByRole("tab", { name: "Board" });
  const routine = list.getByRole("tab", { name: "My routine" });
  const streaks = list.getByRole("tab", { name: "Streaks" });

  await board.press("ArrowRight");
  await expect(routine).toBeFocused();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px";
  });
  await expect(list).toHaveCSS("flex-direction", "column");
  await expect(list).toHaveAttribute("aria-orientation", "vertical");
  await expect(routine).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(streaks).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(routine).toBeFocused();
  await page.keyboard.press("Home");
  await expect(board).toBeFocused();
  await page.keyboard.press("End");
  await expect(streaks).toBeFocused();
  await expect(board).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(streaks).toHaveAttribute("aria-selected", "true");

  await page.setViewportSize({ width: 820, height: 844 });
  await expect(list).toHaveCSS("flex-direction", "row");
  await expect(list).not.toHaveAttribute("aria-orientation", "vertical");
  await expect(streaks).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(routine).toBeFocused();
  await expect(streaks).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Space");
  await expect(routine).toHaveAttribute("aria-selected", "true");
});
