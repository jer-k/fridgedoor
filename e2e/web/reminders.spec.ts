import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { UtcValue } from "../../packages/calendar/src/model.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";

test.use({ hasTouch: true, locale: "en-US", timezoneId: "UTC" });

const settingsRoute = "**/api/displays/*/reminders/settings";

const actionRoute = /\/api\/displays\/[^/]+\/reminders\/[^/]+\/action(?:\?|$)/u;

const sessionZone = "?timeZone=UTC";

const dismiss = (page: Page, title: string) =>
  page.getByRole("button", { name: `Dismiss ${title}`, exact: true });

async function chore(request: APIRequestContext, origin: string, id: string, title: string) {
  const due = UtcValue.make({
    value: Temporal.Now.instant().subtract({ hours: 1 }).toString({ smallestUnit: "second" }),
  });

  await expect(
    await request.post(`${origin}/api/tasks`, {
      data: {
        id,
        title,
        schedule: OnceSchedule.make({ due }),
        partsOfDay: [],
        assignees: [],
        completion: "any",
        position: 0,
      },
    }),
  ).toBeOK();
}

async function enableReminders(page: Page, origin: string) {
  await page.goto(`${origin}/settings`);

  const panel = page.getByRole("region", { name: "Reminders", exact: true });
  const toggle = panel.getByRole("checkbox", { name: "Enable reminders on this display" });

  await expect(toggle).not.toBeChecked();
  await toggle.tap();
  await expect(toggle).toBeChecked();

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/reminders/settings"),
  );

  await panel.getByRole("button", { name: "Save reminders", exact: true }).tap();
  expect((await saved).ok()).toBe(true);
  await expect(panel.getByRole("button", { name: "Save reminders", exact: true })).toBeDisabled();
}

test("opts in with touch, restores focus after peer completion, and respects peer settings @phone", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const title = "Set out the library books and music folder for tomorrow morning";

  await chore(request, origin, "books", title);
  await chore(request, origin, "cat", "Feed the cat");
  await page.goto(`${origin}/tasks`);
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await expect(dismiss(page, title)).toHaveCount(0);

  await enableReminders(page, origin);
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  const button = dismiss(page, title);

  await expect(button).toBeVisible();
  await button.focus();
  await expect(button).toBeFocused();

  await expect(
    await request.put(`${origin}/api/task-completions${sessionZone}`, {
      data: {
        taskId: "books",
        occurrenceKey: "once",
        partOfDay: null,
        memberId: null,
        status: "done",
      },
    }),
  ).toBeOK();
  await expect(button).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Reminders" })).toBeFocused();

  const peer = await context.newPage();

  try {
    await peer.goto(`${origin}/settings`);

    const settings = peer.getByRole("region", { name: "Reminders", exact: true });
    const toggle = settings.getByRole("checkbox", { name: "Enable reminders on this display" });

    await expect(toggle).toBeChecked();
    await toggle.tap();
    await settings.getByRole("button", { name: "Save reminders", exact: true }).tap();
    await expect(dismiss(page, "Feed the cat")).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
    await expect(dismiss(page, "Feed the cat")).toHaveCount(0);
  } finally {
    await peer.close();
  }
});

test("replays a lost action reply and refreshes an unconfirmed reminder without another write", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await chore(request, origin, "cat", "Feed the cat");
  await chore(request, origin, "plants", "Water the plants");

  const writes: Array<string | null> = [];

  await page.route(actionRoute, async (route) => {
    if (route.request().method() !== "POST") return route.continue();

    writes.push(route.request().postData());

    if (writes.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort("connectionreset");
    } else if (writes.length === 3) {
      await route.abort("connectionreset");
    } else {
      await route.continue();
    }
  });

  await enableReminders(page, origin);
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.getByRole("button", { name: "Snooze 10 min for Feed the cat", exact: true }).tap();
  const retry = page.getByRole("button", { name: "Retry action", exact: true });

  await expect(retry).toBeEnabled();
  await retry.press("Enter");
  await expect(retry).toHaveCount(0);
  await expect(dismiss(page, "Feed the cat")).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe(writes[0]);

  const plants = dismiss(page, "Water the plants");

  await plants.tap();
  await expect(retry).toBeEnabled();
  await expect(plants).toBeDisabled();
  await page.getByRole("button", { name: "Refresh reminders", exact: true }).tap();
  await expect(retry).toHaveCount(0);
  await expect(plants).toBeEnabled();
  expect(writes).toHaveLength(3);

  await page.reload();
  await expect(plants).toBeVisible();
  await expect(dismiss(page, "Feed the cat")).toHaveCount(0);
});

test("keeps keyboard focus on settings retry while its response is pending", async ({
  page,
  emptyHousehold: origin,
}) => {
  const started = Promise.withResolvers<void>();
  const respond = Promise.withResolvers<void>();
  let failing = true;

  await page.route(settingsRoute, async (route) => {
    if (failing) return route.abort("connectionreset");

    started.resolve();
    await respond.promise;
    await route.continue();
  });

  try {
    await page.goto(`${origin}/settings`);
    const settings = page.getByRole("region", { name: "Reminders", exact: true });
    const retry = settings.getByRole("button", { name: "Retry loading reminders", exact: true });

    await expect(retry).toBeEnabled();
    await retry.focus();
    failing = false;
    await retry.press("Enter");
    await started.promise;
    await expect(retry).toBeFocused();
    await expect(retry).toHaveAttribute("aria-disabled", "true");
    respond.resolve();
    await expect(
      settings.getByRole("checkbox", { name: "Enable reminders on this display" }),
    ).toBeEnabled();
  } finally {
    respond.resolve();
  }
});
