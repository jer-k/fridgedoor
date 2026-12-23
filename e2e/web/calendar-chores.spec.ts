import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { DateValue, UtcValue } from "../../packages/calendar/src/model-entry.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";

test.use({ timezoneId: "Pacific/Honolulu", locale: "en-US" });

const day = "2032-03-14";

const timeZone = "America/New_York";

async function household(request: APIRequestContext, origin: string) {
  const api = origin + "/api";
  await expect(
    await request.put(api + "/household/time-zone", { data: { timeZone, version: 0 } }),
  ).toBeOK();

  for (const name of ["Ada", "Sam"]) {
    await expect(
      await request.post(api + "/members", {
        data: { name, id: name.toLowerCase(), colour: "#326845" },
      }),
    ).toBeOK();
  }

  const start = UtcValue.make({ value: "2032-03-14T13:00:00Z" });
  await expect(
    await request.post(api + "/calendars", {
      data: {
        value: { id: "home", name: "Home", timeZone, colour: "#326845" },
        ownerId: null,
        source: "local",
      },
    }),
  ).toBeOK();
  await expect(
    await request.post(api + "/calendars/home/events", {
      data: {
        event: { uid: "rehearsal", calendarId: "home", title: "Rehearsal", start },
        overrides: [],
      },
    }),
  ).toBeOK();

  for (const [id, title, completion, due, partsOfDay] of [
    ["plants", "Water the plants", "each", DateValue.make({ value: day }), ["morning", "evening"]],
    ["bins", "Take out recycling", "any", start, []],
    ["someday", "Sort the loft", "any", undefined, []],
  ] as const) {
    await expect(
      await request.post(api + "/tasks", {
        data: {
          id,
          title,
          completion,
          partsOfDay,
          assignees: ["ada", "sam"],
          position: 0,
          schedule: OnceSchedule.make(due === undefined ? {} : { due }),
        },
      }),
    ).toBeOK();
  }

  return origin + "/calendar?date=" + day;
}

const bins = (page: Page) => page.getByRole("checkbox", { name: /Take out recycling/ });

test("aligns the Show chores label with its switch in both densities @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);

  for (const density of ["standard", "wall"]) {
    await page.goto(density === "wall" ? url + "&density=wall" : url);
    const toggle = page.getByRole("switch", { name: "Show chores" });
    const label = page.getByText("Show chores", { exact: true });
    await expect(page.getByText("Rehearsal", { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(() =>
        label.evaluate((el) => {
          if (!(el instanceof HTMLLabelElement) || !el.control) return null;
          const words = el.getBoundingClientRect();
          const button = el.control.getBoundingClientRect();

          return [
            Math.round(words.height),
            Math.round(Math.abs(words.y + words.height / 2 - button.y - button.height / 2)),
          ];
        }),
      )
      .toEqual([density === "wall" ? 56 : 44, 0]);
    await label.tap();
    await expect(toggle).toBeChecked();
    await toggle.tap();
    await expect(toggle).not.toBeChecked();
  }
});

test("opts into scheduled chores and checks the right part and person across reload @phone @pg", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const reads: URL[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/task-occurrences?")) reads.push(new URL(r.url()));
  });
  await page.goto(url);
  await expect(page.getByText("Rehearsal", { exact: true })).toBeVisible();
  const toggle = page.getByRole("switch", { name: "Show chores" });
  await expect(toggle).not.toBeChecked();
  expect(reads).toHaveLength(0);
  await toggle.tap();
  const ada = page.getByRole("checkbox", { name: /Water the plants · Ada · Evening/ });
  const sam = page.getByRole("checkbox", { name: /Water the plants · Sam · Evening/ });
  await expect(ada).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(5);
  await expect(bins(page)).toHaveAccessibleName(/Shared · Ada, Sam · 9:00\sAM/);
  await expect(page.getByText("Sort the loft")).toHaveCount(0);
  expect(reads[0]?.searchParams.get("projection")).toBe("calendar");
  expect(reads[0]?.searchParams.get("from")).toBe("2032-03-14T05:00:00Z");
  expect(reads[0]?.searchParams.get("to")).toBe("2032-03-15T04:00:00Z");
  await ada.press("Space");
  await expect(ada).toBeChecked();
  await expect(ada).toBeFocused();
  await expect(sam).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Ada · Morning/ })).not.toBeChecked();
  await page.reload();
  await expect(ada).toBeChecked();
  await ada.tap();
  await expect(ada).not.toBeChecked();
  await page.getByRole("radio", { name: "Sam", exact: true }).tap();
  await expect(ada).toHaveCount(0);
  await expect(sam).toBeVisible();
  await bins(page).tap();
  await expect(bins(page)).toBeChecked();
  await expect(bins(page)).toHaveAccessibleName(/Done by Sam/);
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByText("No chores scheduled.")).toBeVisible();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(bins(page)).toBeChecked();
  await toggle.tap();
  await expect(bins(page)).toHaveCount(0);
});

test("keeps appointments and pauses saved chores through an outage and stale write @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const schedule = page.getByText("Rehearsal", { exact: true });
  let offline = true;
  await page.route("**/api/task-occurrences?*", (route) =>
    offline ? route.abort() : route.continue(),
  );
  await page.goto(url + "&chores=show");
  const retry = page.getByRole("button", { name: "Retry chores" });
  await expect(retry).toBeVisible();
  await expect(schedule).toBeVisible();
  offline = false;
  await retry.press("Enter");
  await expect(bins(page)).toBeEnabled();
  offline = true;
  await expect(
    await request.post(emptyHousehold + "/api/members", {
      data: { name: "Jules", id: "jules", colour: "#345678" },
    }),
  ).toBeOK();
  await expect(bins(page)).toBeDisabled();
  await expect(schedule).toBeVisible();
  await expect(page.getByText(/Showing saved chores/)).toBeVisible();
  offline = false;
  await retry.click();
  await expect(bins(page)).toBeEnabled();
  await page.route(
    "**/api/task-completions?*",
    async (route) => {
      await expect(
        await request.put(emptyHousehold + "/api/task-completions?timeZone=America%2FNew_York", {
          data: {
            taskId: "bins",
            occurrenceKey: "once",
            partOfDay: null,
            status: "done",
            memberId: "sam",
          },
        }),
      ).toBeOK();
      await route.continue();
    },
    { times: 1 },
  );
  await bins(page).press("Space");
  await expect(page.getByText(/This chore changed/)).toBeVisible();
  await expect(bins(page)).toHaveAccessibleName(/Done by Sam/);
  await page.route("**/api/task-completions?*", (route) => route.abort(), { times: 1 });
  await bins(page).press("Space");
  await expect(page.getByText(/Couldn’t confirm the change/)).toBeVisible();
  await expect(bins(page)).toBeChecked();
  await expect(schedule).toBeVisible();
  await bins(page).press("Space");
  await expect(bins(page)).not.toBeChecked();
});

test("ignores held touch and Space when a shared slot changes on another display", async ({
  browserName,
  page,
  request,
  emptyHousehold,
}) => {
  test.skip(browserName !== "chromium", "Native touch input through Chromium");
  const url = await household(request, emptyHousehold);
  await page.goto(url + "&chores=show");
  const box = bins(page);
  await box.tap({ trial: true });
  const point = await box.boundingBox();

  if (point === null) throw new Error("Expected a visible checkbox");

  const input = await page.context().newCDPSession(page);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/task-completions?")) writes.push(r.method());
  });
  const endpoint = emptyHousehold + "/api/task-completions?timeZone=America%2FNew_York";

  try {
    await input.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: point.x + point.width / 2, y: point.y + point.height / 2 }],
    });
    await expect(
      await request.put(endpoint, {
        data: {
          taskId: "bins",
          occurrenceKey: "once",
          partOfDay: null,
          status: "done",
          memberId: "ada",
        },
      }),
    ).toBeOK();
    await expect(box).toHaveAccessibleName(/Done by Ada/);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await input.detach();
  }

  await box.focus();
  await page.keyboard.down("Space");
  await expect(await request.delete(endpoint + "&taskId=bins&occurrenceKey=once")).toBeOK();
  await expect(box).not.toBeChecked();
  await page.keyboard.up("Space");
  await expect(box).toBeFocused();
  expect(writes).toEqual([]);
  await box.tap();
  await expect(box).toBeChecked();
  expect(writes).toEqual(["PUT"]);
});

test("shares an overdue slot with Today and Tasks during a display change @phone @pg", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await household(request, emptyHousehold);
  await expect(
    await request.post(emptyHousehold + "/api/tasks", {
      data: {
        id: "post",
        title: "Collect the mail",
        assignees: ["ada", "sam"],
        completion: "any",
        partsOfDay: [],
        schedule: OnceSchedule.make({ due: DateValue.make({ value: "2020-05-03" }) }),
        position: 0,
      },
    }),
  ).toBeOK();
  await page.goto(emptyHousehold + "/calendar?chores=show");

  const carried = page
    .getByRole("list", { name: "Carried forward" })
    .getByRole("checkbox", { name: /Collect the mail/ });

  await expect(carried).toHaveAccessibleName(/Due Sun, May 3/);
  const today = await page.context().newPage();
  await today.goto(emptyHousehold + "/today");
  const dashboard = today.getByRole("checkbox", { name: /Collect the mail/ });
  await expect(dashboard).not.toBeChecked();
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route(
    "**/api/task-completions?*",
    async (route) => {
      started.resolve();
      await gate.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const toggle = page.getByRole("switch", { name: "Show chores" });

  try {
    await carried.press("Space");
    await started.promise;
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await toggle.click();
    await expect(carried).toHaveCount(0);
  } finally {
    gate.resolve();
  }

  await expect(dashboard).toBeChecked();
  await toggle.click();
  await expect(carried).toBeChecked();
  await today.goto(emptyHousehold + "/tasks?view=by-person");
  const undo = today.getByRole("button", { name: "Undo Collect the mail for Ada", exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(carried).not.toBeChecked();
  await today.close();
});

test("waits for the roster and explains a members-only outage before retrying @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  let offline = true;
  await page.route("**/api/members", (route) => (offline ? route.abort() : route.continue()));
  await page.goto(url + "&chores=show");
  await expect(page.getByText("Couldn’t load the calendar.")).toBeVisible();
  await expect(page.getByText(/Unknown member/)).toHaveCount(0);
  offline = false;
  await page.getByRole("button", { name: "Try again", exact: true }).first().click();
  await expect(bins(page)).toBeEnabled();
  offline = true;
  await expect(
    await request.post(emptyHousehold + "/api/members", {
      data: { name: "Jules", id: "jules", colour: "#345678" },
    }),
  ).toBeOK();
  await expect(bins(page)).toBeDisabled();
  await expect(page.getByText("Rehearsal", { exact: true })).toBeVisible();
  await expect(page.getByText(/Showing saved chores/)).toBeVisible();
  await expect(page.getByText(/Some actions need a fresh update/)).toBeVisible();
  offline = false;
  await page.getByRole("button", { name: "Retry chores" }).press("Enter");
  await expect(bins(page)).toBeEnabled();
  await expect(page.getByRole("group", { name: "Calendar chores" })).toBeFocused();
});

test("keeps a failed write visible when navigation is attempted during refetch @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.goto(url + "&chores=show");
  await expect(bins(page)).toBeEnabled();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/task-completions?*",
    async (route) => {
      await page.route("**/api/task-occurrences?*", async (read) => {
        started.resolve();
        await release.promise;
        await read.continue();
      });
      await route.abort();
    },
    { times: 1 },
  );

  try {
    await bins(page).press("Space");
    await started.promise;
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await page.getByRole("switch", { name: "Show chores" }).click();
  } finally {
    release.resolve();
  }

  await expect(page.getByText(/Couldn’t confirm the change/)).toContainText("Take out recycling");
  await page.getByRole("button", { name: "Dismiss", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeFocused();
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks/);
});

test("distinguishes a rejected household zone from a confirmed save with a failed refresh @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.goto(url + "&chores=show");
  await expect(bins(page)).toHaveAccessibleName(/9:00\sAM/);
  await page.route(
    "**/api/task-completions?*",
    async (route) => {
      await expect(
        await request.put(emptyHousehold + "/api/household/time-zone", {
          data: { timeZone: "America/Los_Angeles", version: 1 },
        }),
      ).toBeOK();
      await route.continue();
    },
    { times: 1 },
  );
  await bins(page).press("Space");
  await expect(page.getByText(/The household time zone changed/)).toBeVisible();
  await expect(bins(page)).toHaveAccessibleName(/6:00\sAM/);
  await expect(bins(page)).not.toBeChecked();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await page.route("**/api/task-occurrences?*", (route) => route.abort());
  await bins(page).press("Space");
  await expect(page.getByText(/Chore saved/)).toBeVisible();
  await expect(bins(page)).toBeDisabled();
  await page.unroute("**/api/task-occurrences?*");
  await page.getByRole("button", { name: "Retry chores" }).click();
  await expect(bins(page)).toBeChecked();
  await expect(page.getByText(/Chore saved/)).toHaveCount(0);
});

test("prevents a held Agenda appointment from completing a chore after a refresh", async ({
  browserName,
  page,
  request,
  emptyHousehold,
}) => {
  test.skip(browserName !== "chromium", "Native touch input through Chromium");
  await page.setViewportSize({ width: 390, height: 844 });
  const url = (await household(request, emptyHousehold)) + "&chores=show";

  for (const [title, hour] of [
    ["Piano practice", "15"],
    ["Family dinner", "19"],
  ] as const) {
    await expect(
      await request.post(emptyHousehold + "/api/calendars/home/events", {
        data: {
          event: {
            uid: "extra-" + hour,
            title,
            calendarId: "home",
            start: UtcValue.make({ value: day + "T" + hour + ":00:00Z" }),
          },
          overrides: [],
        },
      }),
    ).toBeOK();
  }

  const first = page.getByRole("checkbox").first();
  const agenda = page.getByRole("region", { name: "Calendar agenda" });
  let empty = true;
  await page.route("**/api/occurrences?*", (route) =>
    empty ? route.fulfill({ json: [] }) : route.continue(),
  );
  await page.goto(url);
  await first.waitFor();
  await expect(agenda.getByText("No events scheduled.")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const center = await first.evaluate((el) => {
    const box = el.getBoundingClientRect();

    return { x: box.x + box.width / 2, top: box.y + box.height / 2 + scrollY };
  });

  const gate = Promise.withResolvers<void>();
  const input = await page.context().newCDPSession(page);
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/task-completions?")) writes.push(req.method());
  });

  try {
    empty = false;
    await page.route("**/api/changes", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto(url);
    const appointment = agenda.getByText("Piano practice", { exact: true });
    await appointment.waitFor();
    await first.waitFor();
    await page.evaluate(() => document.fonts.ready);

    const point = await page.evaluate(({ x, top }) => {
      window.scrollTo(0, top - 460);

      return { x, y: top - scrollY };
    }, center);

    expect(
      await agenda.evaluate(
        (el, { x, y }) => el.contains(document.elementFromPoint(x, y)?.closest("button") ?? null),
        point,
      ),
    ).toBe(true);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    empty = true;
    gate.resolve();
    await expect(appointment).toBeHidden();
    await expect(agenda.getByText("No events scheduled.")).toBeVisible();
    await expect
      .poll(() =>
        first.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point),
      )
      .toBe(true);
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: "Jump to date" }).tap();
    await expect(page.getByRole("dialog", { name: "Jump to date" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(writes).toEqual([]);
    await expect(first).not.toBeChecked();
    await first.tap();
    await expect(first).toBeChecked();
    expect(writes).toEqual(["PUT"]);
  } finally {
    gate.resolve();
    await input.detach();
  }
});
