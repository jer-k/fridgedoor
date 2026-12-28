import { expect, test, type Locator, type Page } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

async function openPantry(page: Page) {
  await page.goto(`${workbenchURL}PullToRefreshExample/manual?bare`);
  const viewport = page.getByRole("region", { name: "Pantry inventory" });
  const refresh = page.getByRole("button", { name: "Refresh pantry" });
  const finish = page.getByRole("button", { name: "Finish refresh" });
  const status = page.getByRole("status");
  await expect(viewport.getByText("Oats · 2 bags", { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  return { viewport, refresh, finish, status };
}

async function drag(page: Page, viewport: Locator, distance: number, during?: () => Promise<void>) {
  const box = await viewport.boundingBox();

  if (box === null) throw new Error("The pantry has no scroll region");

  const x = box.x + box.width / 2;
  const y = box.y + (distance < 0 ? 212 : 84);
  const session = await page.context().newCDPSession(page);

  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= 4; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + (distance * step) / 4 }],
      });
    }

    await during?.();
  } finally {
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  }
}

test("the refresh button works by keyboard and keeps focus while busy", async ({ page }) => {
  const { viewport, refresh, finish, status } = await openPantry(page);
  await refresh.focus();
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Refreshing pantry…");
  await expect(viewport).toHaveAttribute("aria-busy", "true");
  await expect(refresh).toBeDisabled();
  await expect(refresh).toBeFocused();
  await page.keyboard.press("Enter");
  await finish.click();
  await expect(status).toHaveText("Pantry updated (1).");
  await expect(refresh).toBeEnabled();

  await refresh.press("Enter");
  await expect(status).toHaveText("Refreshing pantry…");
});

test("a touch pull requests refresh only on release past the threshold", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Native touch input uses the Chromium DevTools Protocol");
  const { viewport, finish, status } = await openPantry(page);

  await drag(page, viewport, 48, async () => {
    await expect(viewport).toHaveAttribute("data-pulling", "");
    await expect(viewport).not.toHaveAttribute("data-armed");
  });
  await expect(status).toBeEmpty();
  await expect(viewport).not.toHaveAttribute("data-pulling");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await drag(page, viewport, 144, async () => {
    await expect(viewport).toHaveAttribute("data-armed", "");
    await expect(viewport.getByText("Pull to refresh", { exact: true })).toHaveCSS(
      "translate",
      "0px 48px",
    );
    await expect(status).toBeEmpty();
  });
  await expect(status).toHaveText("Refreshing pantry…");
  await expect(page.getByText("Refresh requested by pull.")).toBeVisible();
  await expect(viewport).not.toHaveAttribute("data-armed");
  await expect(viewport.getByText("Refreshing…", { exact: true })).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await finish.click();
  await expect(status).toHaveText("Pantry updated (1).");
});

test("touch still activates a nested control and scrolls the inventory", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Native touch input uses the Chromium DevTools Protocol");
  const { viewport, status } = await openPantry(page);
  const setAside = viewport.getByRole("button", { name: "Set aside oats" });
  await setAside.tap();
  await expect(setAside).toHaveAttribute("aria-pressed", "true");
  await drag(page, viewport, -148);
  await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(status).toBeEmpty();
});
