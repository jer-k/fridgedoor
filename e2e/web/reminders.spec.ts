import { expect, type APIRequestContext, type Page, type Request } from "@playwright/test";
import { UtcValue } from "../../packages/calendar/src/model.ts";
import type { Reminder } from "../../packages/domain/src/reminders.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { test } from "../support/isolated-household.ts";
import { settledClock } from "../support/settled-clock.ts";
import { settledSheet } from "../support/settled-sheet.ts";

test.use({ hasTouch: true, locale: "en-US", timezoneId: "UTC" });

const settingsRoute = "**/api/displays/*/reminders/settings";

const actionRoute = /\/api\/displays\/[^/]+\/reminders\/[^/]+\/action(?:\?|$)/u;

const sessionZone = "?timeZone=UTC";

const dismiss = (page: Page, title: string) =>
  page
    .getByRole("complementary", { name: "Reminders", exact: true })
    .getByRole("button", { name: `Dismiss ${title}` });

/** The Reminders card's own wrapper, which takes focus when a focused control goes. */
const card = (page: Page) => page.getByRole("group", { name: "Reminders", exact: true });

async function chore(
  request: APIRequestContext,
  origin: string,
  id: string,
  title: string,
  minutes = 60,
) {
  const due = UtcValue.make({
    value: Temporal.Now.instant().subtract({ minutes }).toString({ smallestUnit: "second" }),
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

async function enableReminders(page: Page, origin: string, leadMinutes?: number) {
  await page.goto(`${origin}/settings`);

  const panel = page.getByRole("region", { name: "Reminders", exact: true });
  await expect(panel.getByRole("heading", { name: "Reminders", level: 3 })).toBeVisible();
  const toggle = panel.getByRole("checkbox", { name: "Enable reminders on this display" });

  await expect(toggle).not.toBeChecked();
  await toggle.tap();
  await expect(toggle).toBeChecked();

  if (leadMinutes !== undefined)
    await panel.getByRole("textbox", { name: "Minutes before an event" }).fill(String(leadMinutes));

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
  await page.getByRole("button", { name: "Snooze 10 min for Feed the cat" }).tap();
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

    const retry = settings.getByRole("button", {
      name: "Try again to load reminders",
      exact: true,
    });

    await expect(retry).toBeEnabled();
    await retry.focus();
    await failReadsUntilNextClick(page, "/reminders/settings");
    failing = false;
    await retry.press("Enter");
    await started.promise;
    await expect(retry).toBeFocused();
    await expect(retry).toHaveAttribute("aria-disabled", "true");
    respond.resolve();
    await expect(
      settings.getByRole("checkbox", { name: "Enable reminders on this display" }),
    ).toBeEnabled();
    await expect(card(page)).toBeFocused();
    const checkbox = settings.getByRole("checkbox", { name: "Enable reminders on this display" });
    const focused = await checkbox.boundingBox();
    await checkbox.focus();
    expect(await checkbox.boundingBox()).toEqual(focused);
  } finally {
    respond.resolve();
  }
});

test("keeps keyboard focus in settings when a focused field becomes disabled @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const resume = Promise.withResolvers<void>();
  let offline = false;

  await page.route(settingsRoute, async (route) => {
    if (route.request().method() === "PUT") await resume.promise;

    if (offline) return route.abort("connectionreset");

    await route.continue();
  });

  try {
    const load = page.waitForResponse(settingsRoute);
    await page.goto(`${origin}/settings`);
    const settings = page.getByRole("region", { name: "Reminders", exact: true });
    const enabled = settings.getByRole("checkbox", { name: "Enable reminders on this display" });
    await expect(enabled).toBeEnabled();
    await enabled.focus();
    await expect(enabled).toBeFocused();
    offline = true;
    await chore(request, origin, "peer-change", "Water seedlings");
    await expect(enabled).toBeDisabled();
    await expect(card(page)).toBeFocused();
    await failReadsUntilNextClick(page, "/reminders/settings");
    offline = false;
    await settings.getByRole("button", { name: "Try again to load reminders" }).press("Enter");
    await expect(enabled).toBeEnabled();
    await enabled.check();
    const minutes = settings.getByRole("textbox", { name: "Minutes before an event" });
    await minutes.fill("25");
    await minutes.press("Enter");
    await expect(minutes).toBeDisabled();
    await expect(card(page)).toBeFocused();
    resume.resolve();
    await expect(minutes).toBeEnabled();
    await expect(card(page)).toBeFocused();
    await minutes.focus();
    const url = (await load).url();
    await expect(
      await request.put(url, {
        data: {
          version: 1,
          enabled: true,
          eventLeadMinutes: null,
          departures: true,
          chores: true,
          quietHours: null,
        },
      }),
    ).toBeOK();
    await expect(minutes).toHaveCount(0);
    await expect(card(page)).toBeFocused();
  } finally {
    resume.resolve();
  }
});

test("distinguishes same-title times and leaves controls reachable on a busy narrow wall @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });

  const zone = "America/Los_Angeles";
  const title = "Swim practice";
  const calendarId = "home";
  const base = Temporal.Now.instant().round({ smallestUnit: "minute", roundingMode: "floor" });
  const first = base.add({ minutes: 50 }).toString();
  const second = base.add({ minutes: 80 }).toString();

  await expect(
    await request.put(`${origin}/api/household/time-zone`, {
      data: { timeZone: zone, version: 0 },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${origin}/api/calendars`, {
      data: {
        value: { id: calendarId, name: "Home", colour: "#27634c", timeZone: zone },
        ownerId: null,
        source: "local",
      },
    }),
  ).toBeOK();

  for (const [uid, instant] of [
    ["early", first],
    ["later", second],
  ] as const) {
    await expect(
      await request.post(`${origin}/api/calendars/${calendarId}/events`, {
        data: {
          event: { uid, calendarId, title, start: UtcValue.make({ value: instant }) },
          overrides: [],
        },
      }),
    ).toBeOK();
  }

  for (let index = 0; index < 8; index += 1)
    await chore(request, origin, `shelf-${index}`, `Water the seedlings on shelf ${index + 1}`);

  await enableReminders(page, origin, 120);
  await page.goto(`${origin}/tasks?density=wall`);

  const list = page.getByRole("list", { name: "Due reminders", exact: true });

  await expect(list.getByRole("listitem")).toHaveCount(10);

  const { height, scrollHeight, width, scrollWidth } = await list.evaluate((element) => ({
    height: element.clientHeight,
    width: element.clientWidth,
    scrollHeight: element.scrollHeight,
    scrollWidth: element.scrollWidth,
  }));

  expect(scrollHeight).toBeGreaterThan(height);
  expect(scrollWidth).toBeLessThanOrEqual(width);

  const add = page.getByRole("button", { name: "Add task", exact: true });

  await expect(add).toBeInViewport();
  await add.tap();
  const editor = page.getByRole("dialog", { name: "Add task", exact: true });

  await settledSheet(editor);
  await editor.getByRole("button", { name: "Cancel", exact: true }).tap();
  await expect(editor).toHaveCount(0);

  const localDay = new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    dateStyle: "medium",
    timeZone: zone,
  });

  const localClock = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

  const timing = (instant: string) => {
    const date = Date.parse(instant);

    return `Starts ${localDay.format(date)} at ${localClock.format(date)}`;
  };

  const earlier = page.getByRole("button", {
    name: `Dismiss ${title}. ${timing(first)}`,
    exact: true,
  });

  const later = page.getByRole("button", {
    name: `Dismiss ${title}. ${timing(second)}`,
    exact: true,
  });

  await expect(list.getByRole("listitem").filter({ has: earlier })).toContainText(timing(first));
  await expect(list.getByRole("listitem").filter({ has: later })).toContainText(timing(second));
  await earlier.tap();
  await expect(earlier).toHaveCount(0);
  await expect(later).toBeEnabled();
});

async function captureRelease(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener(
      "click",
      (event) => {
        if (event.detail !== 0) document.documentElement.dataset["observedRelease"] = "yes";
      },
      true,
    );
  });
}

async function stackedChores(page: Page, request: APIRequestContext, origin: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await chore(request, origin, "first", "Feed the cat", 90);
  await chore(request, origin, "next", "Pack lunch");
  await enableReminders(page, origin);
  await captureRelease(page);
  await page.goto(origin + "/tasks");

  const first = dismiss(page, "Feed the cat");
  const next = dismiss(page, "Pack lunch");
  const writes: string[] = [];

  page.on("request", (req) => {
    if (req.method() === "POST" && actionRoute.test(req.url())) writes.push(req.url());
  });

  await first.tap({ trial: true });
  const box = await first.boundingBox();

  if (box === null) throw new Error("Expected a visible dismiss button");
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  const replaced = async () => {
    await expect(first).toHaveCount(0);
    await expect(next).toBeEnabled();
    expect(
      await next.evaluate(
        (button, { x, y }) => button.contains(document.elementFromPoint(x, y)),
        point,
      ),
    ).toBe(true);
  };

  const complete = async () => {
    await expect(
      await request.put(origin + "/api/task-completions" + sessionZone, {
        data: {
          taskId: "first",
          occurrenceKey: "once",
          partOfDay: null,
          memberId: null,
          status: "done",
        },
      }),
    ).toBeOK();
    await replaced();
  };

  return { first, next, writes, point, replaced, complete };
}

test("a native touch held while a peer replaces a reminder cannot dismiss the next row", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
  const { next, writes, point, complete } = await stackedChores(page, request, origin);
  const input = await page.context().newCDPSession(page);

  try {
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await complete();
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("html")).toHaveAttribute("data-observed-release", "yes");
    expect(writes).toEqual([]);
    await next.tap();
    await expect(next).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    await input.detach();
  }
});

test("a native touch held while its reminder gets a new version writes nothing", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
  let version: string | null = null;

  await page.route(/\/api\/displays\/[^/]+\/reminders\?/u, async (route) => {
    const response = await route.fetch();
    const inbox = await response.json();

    const items = inbox.items.map((item: typeof Reminder.Type) =>
      version === null ? item : { ...item, version },
    );

    await route.fulfill({ response, json: { ...inbox, items } });
  });

  const { first, writes, point } = await stackedChores(page, request, origin);
  const button = await first.elementHandle();
  const input = await page.context().newCDPSession(page);

  try {
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    version = "42181081-e714-4740-9ec5-12f16550bf95";
    await chore(request, origin, "peer", "Water seedlings", 30);
    await expect(page.getByRole("list", { name: "Due reminders" })).toContainText(
      "Water seedlings",
    );
    expect(await button?.evaluate((element) => element.isConnected)).toBe(true);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("html")).toHaveAttribute("data-observed-release", "yes");
    expect(writes).toEqual([]);
    await first.tap();
    await expect.poll(() => writes.length).toBe(1);
  } finally {
    await input.detach();
  }
});

test("a held Space cannot transfer to a peer replacement @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { first, next, writes, complete } = await stackedChores(page, request, origin);
  await first.focus();
  await page.keyboard.down("Space");
  await complete();
  await page.keyboard.up("Space");
  await expect(page.getByRole("complementary", { name: "Reminders" })).toBeFocused();
  expect(writes).toEqual([]);
  await next.press("Space");
  await expect(next).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

async function freezePressClock(page: Page) {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
}

test("a rapid second tap does not dismiss the reminder that moves underneath @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { next, point, writes, replaced } = await stackedChores(page, request, origin);
  await freezePressClock(page);
  await page.touchscreen.tap(point.x, point.y);
  await replaced();
  await page.clock.fastForward(150);
  await page.touchscreen.tap(point.x, point.y);
  await page.clock.fastForward(500);
  await page.clock.resume();
  await expect(next).toBeEnabled();
  expect(writes).toHaveLength(1);
  await next.tap();
  await expect(next).toHaveCount(0);
  expect(writes).toHaveLength(2);
});

/** The task tab lying under a point, which must not be the selected one. */
async function unselectedTabAt(page: Page, point: { x: number; y: number }) {
  const name = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="tab"]')?.textContent ?? "",
    point,
  );

  expect(["My routine", "Streaks"]).toContain(name);

  return page.getByRole("tab", { name, exact: true });
}

for (const removal of ["completion", "opt-out"] as const) {
  test(`removing the final reminder by ${removal} during a press cannot activate a page control underneath`, async ({
    page,
    request,
    browserName,
    emptyHousehold: origin,
  }) => {
    test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      await request.post(origin + "/api/members", {
        data: { id: "ada", name: "Ada", colour: "#27634c" },
      }),
    ).toBeOK();
    await chore(request, origin, "cat", "Feed the cat");

    const saved = page.waitForResponse(
      (res) => res.request().method() === "PUT" && res.url().endsWith("/reminders/settings"),
    );

    await enableReminders(page, origin);
    const response = await saved;
    const { id, ...settings } = await response.json();
    await captureRelease(page);
    await page.goto(origin + "/tasks");
    await expect(page.getByRole("tab", { name: "My routine", exact: true })).toBeVisible();
    const action = dismiss(page, "Feed the cat");
    await action.tap({ trial: true });
    const box = await action.boundingBox();

    if (box === null) throw new Error("Expected dismiss target");
    const point = { x: box.x + box.width - 16, y: box.y + box.height - 8 };
    const log: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && actionRoute.test(r.url())) log.push(r.url());
    });
    const input = await page.context().newCDPSession(page);

    try {
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });

      if (removal === "opt-out") {
        await expect(
          await request.put(origin + "/api/displays/" + id + "/reminders/settings", {
            data: { ...settings, enabled: false },
          }),
        ).toBeOK();
      } else
        await expect(
          await request.put(origin + "/api/task-completions" + sessionZone, {
            data: {
              taskId: "cat",
              occurrenceKey: "once",
              memberId: null,
              partOfDay: null,
              status: "done",
            },
          }),
        ).toBeOK();
      await expect(action).toHaveCount(0);
      const underneath = await unselectedTabAt(page, point);
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(page.locator("html")).toHaveAttribute("data-observed-release", "yes");
      expect(log).toEqual([]);
      await expect(underneath).toHaveAttribute("aria-selected", "false");
      await page.touchscreen.tap(point.x, point.y);
      await expect(underneath).toHaveAttribute("aria-selected", "true");
    } finally {
      await input.detach();
    }
  });
}

test("shows a focused empty state after a keyboard dismissal and hides it on Tab @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await chore(request, origin, "cat", "Feed the cat");
  await enableReminders(page, origin);
  await page.goto(origin + "/tasks");
  const action = dismiss(page, "Feed the cat");
  await action.press("Enter");
  await expect(action).toHaveCount(0);
  const inbox = page.getByRole("complementary", { name: "Reminders" });
  await expect(inbox).toBeFocused();
  await expect(inbox.getByText("No reminders due.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(inbox.getByText("No reminders due.")).not.toBeVisible();
});

test("allows a native scroll beginning on Dismiss without submitting an action", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
  await chore(request, origin, "third", "Walk the dog", 40);
  await chore(request, origin, "fourth", "Water herbs", 30);
  const { writes, point } = await stackedChores(page, request, origin);
  const list = page.getByRole("list", { name: "Due reminders" });
  const input = await page.context().newCDPSession(page);

  try {
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });

    for (const delta of [8, 25, 45, 65, 85]) {
      await input.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: point.x, y: point.y - delta }],
      });
    }

    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(10);
    expect(writes).toEqual([]);
  } finally {
    await input.detach();
  }
});

test("a second press starting 150 ms after dismissal still belongs to the old row at 650 ms", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
  const { next, point, writes, replaced } = await stackedChores(page, request, origin);
  const input = await page.context().newCDPSession(page);

  try {
    await freezePressClock(page);
    await page.touchscreen.tap(point.x, point.y);
    await replaced();
    await page.clock.fastForward(150);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.clock.fastForward(500);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.resume();
    await expect(next).toBeEnabled();
    expect(writes).toHaveLength(1);
    await next.tap();
    await expect(next).toHaveCount(0);
    expect(writes).toHaveLength(2);
  } finally {
    await input.detach();
  }
});

test("a rapid press cannot activate the page underneath a dismissed final reminder on a late release", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires a native CDP touch sequence");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    await request.post(origin + "/api/members", {
      data: { id: "ada", name: "Ada", colour: "#27634c" },
    }),
  ).toBeOK();
  await chore(request, origin, "cat", "Feed the cat");
  await enableReminders(page, origin);
  await page.goto(origin + "/tasks");
  const action = dismiss(page, "Feed the cat");
  await action.tap({ trial: true });
  const box = await action.boundingBox();

  if (box === null) throw new Error("Expected dismiss target");
  const point = { x: box.x + box.width - 16, y: box.y + box.height - 8 };
  const input = await page.context().newCDPSession(page);

  try {
    await freezePressClock(page);
    await page.touchscreen.tap(point.x, point.y);
    await expect(action).toHaveCount(0);
    await expect(page.getByText("No reminders due.")).toBeHidden();
    await page.clock.fastForward(150);
    const underneath = await unselectedTabAt(page, point);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.clock.fastForward(500);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.clock.resume();
    await page.waitForTimeout(250);
    await expect(underneath).toHaveAttribute("aria-selected", "false");
    await underneath.tap();
    await expect(underneath).toHaveAttribute("aria-selected", "true");
  } finally {
    await input.detach();
  }
});

for (const mode of ["night-schedule", "screensaver"] as const) {
  test(`wall ${mode} pauses the visible inbox and consumes the wake tap over a due reminder`, async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    await keepHouseholdChangesAlive(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await chore(request, origin, "cat", "Feed the cat");

    const saved = page.waitForResponse(
      (res) => res.request().method() === "PUT" && res.url().endsWith("/reminders/settings"),
    );

    await enableReminders(page, origin);
    const display = (await saved).url().replace("/reminders/settings", "");
    await expect(
      await request.put(display + "/" + mode, {
        data:
          mode === "screensaver"
            ? { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 30 }
            : { version: 0, enabled: true, start: "22:00", end: "07:00" },
      }),
    ).toBeOK();

    const now = Date.parse("2026-12-12T22:10:00Z");
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 5000);
    const pending = new Set<Request>();
    page.on("request", (req) => {
      if (/\/api\/(?!changes$)/u.test(req.url())) pending.add(req);
    });
    page.on("requestfinished", (req) => pending.delete(req));
    page.on("requestfailed", (req) => pending.delete(req));

    const advanceAwake = async (ms: number) => {
      const step = 3000;

      for (let elapsed = 0; elapsed < ms; elapsed += step) {
        await expect.poll(() => pending.size).toBe(0);
        await page.clock.runFor(Math.min(step, ms - elapsed));
      }
    };

    const reads: string[] = [];
    const actions: string[] = [];

    page.on("request", (req) => {
      if (req.url().startsWith(display + "/reminders?") && !req.url().includes("wakeOnly="))
        reads.push(req.url());

      if (actionRoute.test(req.url())) actions.push(req.url());
    });
    await page.goto(origin + "/today?density=wall");
    const button = dismiss(page, "Feed the cat");
    const wake = page.getByRole("button", { name: "Wake display" });
    await expect(button).toBeVisible();
    await expect(page.locator("[data-idle-zone]")).toBeVisible();
    const bounds = await button.boundingBox();

    if (bounds === null) throw new Error("Missing reminder action");

    const activePoll = page.waitForResponse(
      (response) =>
        response.url().startsWith(display + "/reminders?") &&
        !response.url().includes("wakeOnly=") &&
        response.ok(),
    );

    await page.clock.fastForward(25_000);
    await activePoll;
    await advanceAwake(123_000);
    await expect(wake).toBeVisible();
    await expect(page.locator(".reminder-items")).toHaveCount(0);
    const pausedReads = reads.length;
    await page.clock.runFor(61_000);
    expect(reads).toHaveLength(pausedReads);
    await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await expect(wake).toBeHidden();
    await expect(button).toBeVisible();
    expect(reads.length).toBeGreaterThan(pausedReads);
    expect(actions).toEqual([]);

    if (mode === "screensaver") {
      await expect(page.locator('[data-screensaver-timers="clear"]')).toHaveCount(1);
      await button.focus();

      const poll = page.waitForResponse(
        (response) =>
          response.url().startsWith(display + "/reminders?") &&
          !response.url().includes("wakeOnly=") &&
          response.ok(),
      );

      await page.clock.fastForward(25_000);
      await poll;
      await expect(button).toBeFocused();
      await advanceAwake(123_000);
      await expect(wake).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(wake).toBeHidden();
      await expect(button).toBeVisible();
      await expect(page.getByRole("complementary", { name: "Reminders" })).toBeFocused();
      expect(actions).toEqual([]);
    }

    await page.clock.runFor(1000);
    await button.tap();
    await expect(button).toHaveCount(0);
    expect(actions).toHaveLength(1);
  });
}

test("returns focus to the inbox when a retry succeeds during a read failure", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await chore(request, origin, "cat", "Feed the cat");
  await enableReminders(page, origin);
  await page.goto(origin + "/tasks");
  const button = dismiss(page, "Feed the cat");
  await expect(button).toBeEnabled();
  await page.route("**/reminders?*", (route) => route.abort("connectionreset"));
  await page.route(actionRoute, (route) => route.abort("connectionreset"), { times: 1 });
  await button.press("Enter");
  const retry = page.getByRole("button", { name: "Retry action" });
  await expect(retry).toBeEnabled();
  await expect(page.getByText(/Couldn’t load reminders/u)).toBeVisible();
  await expect(retry).toBeEnabled();
  await retry.press("Enter");
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Reminders" })).toBeFocused();
});

test("a queued second touch uses the input time even when delivered late", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Requires native CDP touch timestamps");
  const { next, point, writes, replaced } = await stackedChores(page, request, origin);
  const input = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    window.addEventListener(
      "click",
      (event) => {
        document.documentElement.dataset["firstTap"] = String(
          event.timeStamp + performance.timeOrigin,
        );
      },
      { capture: true, once: true },
    );
  });

  try {
    await page.touchscreen.tap(point.x, point.y);
    await replaced();
    const first = Number(await page.locator("html").getAttribute("data-first-tap"));
    expect(first).toBeGreaterThan(0);
    await page.waitForFunction(
      (at) => performance.timeOrigin + performance.now() > at + 650,
      first,
    );
    await page.evaluate(() => {
      window.addEventListener(
        "pointerdown",
        (event) => {
          document.documentElement.dataset["secondTouch"] = String(
            event.timeStamp + performance.timeOrigin,
          );
        },
        { capture: true, once: true },
      );
    });
    await input.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
      timestamp: (first + 150) / 1000,
    });
    await input.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
      timestamp: (first + 180) / 1000,
    });
    const second = Number(await page.locator("html").getAttribute("data-second-touch"));
    expect(Math.abs(second - first - 150)).toBeLessThan(5);
    await expect(next).toBeEnabled();
    expect(writes).toHaveLength(1);
    await next.tap();
    await expect(next).toHaveCount(0);
    expect(writes).toHaveLength(2);
  } finally {
    await input.detach();
  }
});

for (const arrival of ["settings", "inbox", "touch", "scroll", "blur"] as const) {
  test(`keeps the private photo chooser under a press through late reminder ${arrival}`, async ({
    page,
    request,
    browserName,
    emptyHousehold: origin,
  }) => {
    const touch = arrival === "touch" || arrival === "scroll";
    test.skip(touch && browserName !== "chromium", "Native touch dispatch uses CDP");
    await page.setViewportSize({ width: 1920, height: 1080 });
    const id = crypto.randomUUID();
    await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), id);

    if (arrival !== "settings") {
      await chore(request, origin, "tidy", "Tidy up");
      await expect(
        await request.put(`${origin}/api/displays/${id}/reminders/settings`, {
          data: {
            version: 0,
            enabled: true,
            eventLeadMinutes: null,
            departures: false,
            chores: true,
            quietHours: null,
          },
        }),
      ).toBeOK();
    }

    await page.route("**/screensaver/capability", (route) =>
      route.fulfill({
        json: { id, version: 1, enabled: true, privatePhotosAllowed: true },
      }),
    );
    const started = Promise.withResolvers<void>();
    const respond = Promise.withResolvers<void>();
    await page.route(arrival === "settings" ? settingsRoute : "**/reminders?*", async (route) => {
      started.resolve();
      await respond.promise;
      await route.continue();
    });
    const input = touch ? await page.context().newCDPSession(page) : null;

    try {
      await page.goto(origin + "/settings");
      const choose = page.getByRole("button", { name: "Choose private photos" });
      const save = page.getByRole("button", { name: "Save reminders" });

      const due = page
        .getByRole("complementary", { name: "Reminders" })
        .getByText("Tidy up", { exact: true });

      await started.promise;
      await expect(choose).toBeEnabled();

      if (arrival !== "settings") await expect(save).toBeVisible();
      await expect(page.getByText("Your household has no members yet.")).toBeVisible();
      await expect(page.getByText("Your household has no calendars yet.")).toBeVisible();
      await expect(page.getByText("No countdowns yet.")).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Home layout" })).toBeEnabled();

      await expect(page.getByRole("button", { name: "Save time zone" })).toBeVisible();
      await expect(page.getByRole("radio", { name: "System", exact: true })).toBeEnabled();
      await expect(page.getByRole("switch", { name: "Enable dim clock" })).toBeEnabled();
      await expect(page.getByRole("switch", { name: "Enable demo slideshow" })).toBeEnabled();

      await page.evaluate(async () => {
        await document.fonts.ready;
        document.documentElement.style.setProperty("overflow-anchor", "none");
      });
      await choose.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const bounds = await choose.boundingBox();

      if (bounds === null) throw new Error("No chooser button");
      const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };

      const hitsChooser = () =>
        choose.evaluate(
          (button, { x, y }) => button.contains(document.elementFromPoint(x, y)),
          point,
        );

      expect(await hitsChooser()).toBe(true);
      let picks = 0;
      page.on("filechooser", () => {
        picks += 1;
      });

      if (input !== null)
        await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      }

      expect(await hitsChooser()).toBe(true);
      respond.resolve();
      await expect(arrival === "settings" ? save : due).toBeAttached();
      expect(await hitsChooser()).toBe(true);

      const height = () =>
        due.evaluate((label) => label.closest(".reminder-center")?.getBoundingClientRect().height);

      if (arrival !== "settings") expect(await height()).toBe(0);

      expect(picks).toBe(0);

      if (arrival === "blur" || arrival === "scroll") {
        if (input !== null) {
          const before = await page.evaluate(() => scrollY);

          for (const dy of [50, 115, 180, 240])
            await input.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x: point.x, y: point.y - dy }],
            });

          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
        } else {
          await page.evaluate(() => window.dispatchEvent(new Event("blur")));
          await expect.poll(height).toBeGreaterThan(0);
          await page.mouse.move(12, 12);
          await page.mouse.up();
        }

        await expect.poll(height).toBeGreaterThan(0);
        await dismiss(page, "Tidy up").tap();
        await expect(due).toHaveCount(0);
        expect(picks).toBe(0);

        return;
      }

      const picked = page.waitForEvent("filechooser");

      if (input !== null)
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();
      await (await picked).setFiles([]);

      if (arrival !== "settings") await expect.poll(height).toBeGreaterThan(0);
      const fresh = page.waitForEvent("filechooser");

      if (touch) await choose.tap();
      else await choose.click();
      await (await fresh).setFiles([]);
      expect(picks).toBe(2);
    } finally {
      respond.resolve();

      if (!page.isClosed()) await input?.detach();
    }
  });
}

test("an interrupted context press cannot hide a new reminder on Tasks", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await expect(
    await request.post(origin + "/api/members", {
      data: { id: "ada", name: "Ada", colour: "#27634c" },
    }),
  ).toBeOK();
  await enableReminders(page, origin);
  const inbox = page.waitForResponse((response) => response.url().includes("/reminders?"));
  await page.goto(origin + "/tasks");
  const add = page.getByRole("button", { name: "Add task", exact: true });
  expect((await inbox).ok()).toBe(true);
  await expect(add).toBeEnabled();

  for (const [index, { button, ctrlKey }] of [
    { button: 2, ctrlKey: false },
    { button: 0, ctrlKey: true },
    { button: 0, ctrlKey: false },
  ].entries()) {
    const title = `Check herbs ${index}`;
    await add.dispatchEvent("pointerdown", {
      button,
      ctrlKey,
      isPrimary: true,
      pointerType: "mouse",
    });

    if (button === 0 && !ctrlKey) await add.dispatchEvent("contextmenu");
    await chore(request, origin, `herbs-${index}`, title);
    const action = dismiss(page, title);
    await expect(action).toBeInViewport();
    await action.press("Enter");
    await expect(action).toHaveCount(0);
  }
});

test("allows a type and a timed series through quiet hours @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const id = crypto.randomUUID();
  await page.addInitScript((value) => localStorage.setItem("fridgedoor.display-id", value), id);
  const now = Temporal.Now.instant();

  const quietHours = {
    start: now
      .subtract({ minutes: 30 })
      .toZonedDateTimeISO("UTC")
      .toPlainTime()
      .toString({ smallestUnit: "minute" }),
    end: now
      .add({ hours: 1 })
      .toZonedDateTimeISO("UTC")
      .toPlainTime()
      .toString({ smallestUnit: "minute" }),
  };

  await expect(
    await request.put(`${origin}/api/displays/${id}/reminders/settings`, {
      data: {
        version: 0,
        enabled: true,
        eventLeadMinutes: 30,
        departures: true,
        chores: false,
        quietExceptions: { event: false, departure: false, chore: true },
        quietHours,
      },
    }),
  ).toBeOK();

  const { eventPath } = await calendarReminders(request, origin, now.add({ minutes: 12 }), [
    ["flag", "Swim lesson"],
    ["plain", "Music practice"],
  ]);

  const travel = await (await request.get(`${eventPath("plain")}/travel`)).json();
  await expect(
    await request.put(`${eventPath("plain")}/travel`, {
      data: { ...travel, travelMinutes: 30 },
    }),
  ).toBeOK();

  await page.goto(`${origin}/settings`);
  const exceptions = page.getByRole("group", { name: "Allow during quiet hours" });
  const chores = exceptions.getByRole("checkbox", { name: "Chores" });
  await expect(chores).toBeDisabled();
  await expect(chores).toBeChecked();
  await expect(exceptions.getByRole("checkbox", { name: "Upcoming events" })).not.toBeChecked();
  const departure = exceptions.getByRole("checkbox", { name: "Time to leave" });
  await departure.tap();
  await expect(departure).toBeChecked();
  await page.getByRole("button", { name: "Save reminders" }).tap();
  await expect(page.getByRole("button", { name: "Save reminders" })).toBeDisabled();
  await expect(chores).toBeChecked();

  const reminders = page.getByRole("complementary", { name: "Reminders" });
  await expect(reminders).toContainText("Time to leave");
  await expect(reminders).toContainText("Music practice");
  await expect(reminders).not.toContainText("Upcoming event");
  await expect(reminders).not.toContainText("Swim lesson");

  await page.goto(
    `${origin}/calendar?date=${now.add({ minutes: 12 }).toZonedDateTimeISO("UTC").toPlainDate()}&calendarView=agenda`,
  );
  await page.getByRole("button", { name: /Swim lesson/u }).tap();
  const dialog = page.getByRole("dialog", { name: "Swim lesson" });
  const allow = dialog.getByRole("switch", { name: "Show during quiet hours" });
  await expect(allow).toBeEnabled();
  await expect(allow).not.toBeChecked();
  await allow.tap();
  await expect(allow).toBeChecked();
  await expect(allow).toBeEnabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(reminders).toContainText("Swim lesson");
  await expect(reminders.getByRole("listitem").filter({ hasText: "Music practice" })).toHaveCount(
    1,
  );
});

async function calendarReminders(
  request: APIRequestContext,
  origin: string,
  start: Temporal.Instant,
  events: ReadonlyArray<readonly [string, string]>,
) {
  const calendarId = "reminders";
  const eventPath = (uid: string) => `${origin}/api/calendars/${calendarId}/events/${uid}`;
  const instant = start.toString({ smallestUnit: "second" });
  await expect(
    await request.post(`${origin}/api/calendars`, {
      data: {
        value: { id: calendarId, name: "Home", colour: "#27634c", timeZone: "UTC" },
        source: "local",
        ownerId: null,
      },
    }),
  ).toBeOK();

  for (const [uid, title] of events) {
    await expect(
      await request.post(eventPath(uid).replace(`/${uid}`, ""), {
        data: {
          event: { calendarId, uid, title, start: UtcValue.make({ value: instant }) },
          overrides: [],
        },
      }),
    ).toBeOK();
  }

  return { eventPath };
}

for (const mode of ["night-schedule", "screensaver"] as const) {
  test(`an allowed new reminder wakes the wall ${mode} once and it dims again @phone`, async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await keepHouseholdChangesAlive(page);
    const advance = settledClock(page);
    const id = crypto.randomUUID();
    await page.addInitScript((value) => localStorage.setItem("fridgedoor.display-id", value), id);
    const display = `${origin}/api/displays/${id}`;
    const realNow = Temporal.Now.instant();
    const initial = realNow.subtract({ minutes: 5 });

    const quietHours = {
      start: initial
        .subtract({ minutes: 30 })
        .toZonedDateTimeISO("UTC")
        .toPlainTime()
        .toString({ smallestUnit: "minute" }),
      end: initial
        .add({ hours: 1 })
        .toZonedDateTimeISO("UTC")
        .toPlainTime()
        .toString({ smallestUnit: "minute" }),
    };

    await expect(
      await request.put(`${display}/reminders/settings`, {
        data: {
          version: 0,
          enabled: true,
          eventLeadMinutes: 15,
          departures: false,
          chores: false,
          quietHours,
        },
      }),
    ).toBeOK();
    await expect(
      await request.put(`${display}/${mode}`, {
        data:
          mode === "night-schedule"
            ? { version: 0, enabled: true, ...quietHours }
            : { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 30 },
      }),
    ).toBeOK();

    const { eventPath } = await calendarReminders(request, origin, realNow.add({ minutes: 14 }), [
      ["flag", "Swim lesson"],
      ["plain", "Music practice"],
    ]);

    await page.clock.install({ time: initial.epochMilliseconds });
    await page.clock.pauseAt(initial.epochMilliseconds + 1000);
    await page.goto(`${origin}/today?density=wall`);

    if (mode === "screensaver") {
      await expect(page.locator('[data-screensaver-timers="clear"]')).toHaveCount(1);
    }

    await expect(page.locator("[data-idle-zone]")).toBeVisible();
    const wake = page.getByRole("button", { name: "Wake display" });

    const read = () =>
      page.waitForResponse(
        (response) =>
          response.url().startsWith(`${display}/reminders?`) &&
          response.url().includes("wakeOnly=") &&
          response.ok(),
      );

    const firstDimmed = read();

    await expect(async () => {
      await advance(123_000);
      await expect(wake).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await firstDimmed;

    const denied = read();
    await advance(21_000);
    expect((await (await denied).json()).items).toEqual([]);
    await expect(wake).toBeVisible();

    const exception = await (await request.get(`${eventPath("flag")}/reminder-exception`)).json();

    const refreshed = page.waitForResponse((response) =>
      response.url().endsWith("/api/kitchen-timers"),
    );

    await expect(
      await request.put(`${eventPath("flag")}/reminder-exception`, {
        data: { ...exception, allowed: true },
      }),
    ).toBeOK();
    await refreshed;
    const allowed = read();
    await advance(104_000);
    await allowed;
    await expect(wake).toBeHidden();
    const inbox = page.getByRole("complementary", { name: "Reminders", exact: true });
    await expect(inbox).toContainText("Swim lesson");
    await expect(inbox).not.toContainText("Music practice");

    const dimmedAgain = read();
    await advance(123_000);
    await expect(wake).toBeVisible();
    await dimmedAgain;
    const repeat = read();
    await advance(21_000);
    expect((await (await repeat).json()).items).toHaveLength(1);
    await expect(wake).toBeVisible();
  });
}
