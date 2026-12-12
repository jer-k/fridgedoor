import { expect, test, type Page } from "@playwright/test";

function displaySettings(page: Page) {
  const panel = page.getByRole("region", { name: "Display" });

  return {
    id: panel.getByText(/^[0-9a-f-]{36}$/u),
    launch: panel.getByRole("combobox", { name: "Open from home" }),
    density: panel.getByRole("combobox", { name: "Home layout" }),
    idle: panel.getByRole("switch", { name: "Return to Today when idle" }),
  };
}

test("starts from per-browser preferences and preserves explicit links and task views", async ({
  page,
  browser,
}) => {
  await page.goto("/settings");
  const display = displaySettings(page);
  await expect(display.launch).toHaveValue("tasks");
  await expect(display.density).toHaveValue("standard");

  await display.launch.selectOption("today");
  await expect(display.launch).toBeEnabled();
  await display.density.selectOption("wall");
  await expect(display.density).toBeEnabled();
  const id = await display.id.innerText();

  await page.goto("/?view=by-time-of-day");
  await expect(page).toHaveURL(/\/today\?view=by-time-of-day&density=wall$/u);
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

  await page.goto("/calendar?date=2026-12-12&calendarView=week");
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-12&calendarView=week$/u);

  await page.goto("/settings");
  await expect(display.id).toHaveText(id);
  await expect(display.launch).toHaveValue("today");
  await expect(display.density).toHaveValue("wall");

  const separateInstallation = await browser.newContext();

  try {
    const other = await separateInstallation.newPage();
    const origin = new URL(page.url()).origin;
    await other.goto(origin);
    await expect(other).toHaveURL(/\/tasks(?:\?.*)?$/u);
    await other.goto(`${origin}/settings`);
    const otherDisplay = displaySettings(other);
    await expect(otherDisplay.id).toBeVisible();
    expect(await otherDisplay.id.innerText()).not.toBe(id);
    await expect(otherDisplay.launch).toHaveValue("tasks");
    await expect(otherDisplay.density).toHaveValue("standard");
  } finally {
    await separateInstallation.close();
  }
});

test("reflects direct saves in tabs of the same installation and launches from the offline cache", async ({
  page,
  request,
  context,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("fridgedoor.display-id") === null) {
      localStorage.setItem("fridgedoor.wall-idle-return", "true");
    }
  });
  await page.goto("/settings");
  const display = displaySettings(page);
  await expect(display.id).toBeVisible();
  await expect(display.id).toHaveText(/^[0-9a-f-]{36}$/u);
  await expect(display.idle).toBeChecked();

  const other = await context.newPage();

  try {
    await other.goto("/settings");
    const otherDisplay = displaySettings(other);
    const id = await display.id.innerText();
    await expect(otherDisplay.id).toHaveText(id);

    const endpoint = `/api/displays/${id}`;
    const response = await request.get(endpoint);
    expect(response.ok()).toBe(true);
    const current: unknown = await response.json();
    expect(current).toMatchObject({ version: 1, wallIdleReturn: true });

    const saved = await request.put(endpoint, {
      data: { version: 1, launch: "calendar", density: "wall", wallIdleReturn: false },
    });

    expect(saved.ok()).toBe(true);

    for (const view of [display, otherDisplay]) {
      await expect(view.launch).toHaveValue("calendar");
      await expect(view.density).toHaveValue("wall");
      await expect(view.idle).not.toBeChecked();
    }

    await page.route("**/api/displays/*", (route) => route.abort());
    await page.goto("/");
    await expect(page).toHaveURL(/\/calendar\?density=wall$/u);
  } finally {
    await other.close();
  }
});
