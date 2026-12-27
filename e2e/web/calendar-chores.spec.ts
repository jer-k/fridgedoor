import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { DateValue, UtcValue } from "../../packages/calendar/src/model-entry.ts";
import { Schema } from "effect";
import { OnceSchedule, RepeatingSchedule, Task } from "../../packages/domain/src/tasks.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

test.use({ timezoneId: "Pacific/Honolulu", locale: "en-US" });

const day = "2032-03-14";

const timeZone = "America/New_York";

/** The panel takes focus just after it opens, which would take it back from a control used sooner. */
async function panelFocused(page: Page) {
  await expect(page.getByRole("group", { name: "Calendar chores" })).toBeFocused();
}

async function household(
  request: APIRequestContext,
  origin: string,
  instant = "2032-03-14T13:00:00Z",
) {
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

  const start = UtcValue.make({ value: instant });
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

test("opts into scheduled chores and checks the right part and person across reload @phone", async ({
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

for (const view of ["agenda", "people"]) {
  test(
    "keeps appointments and pauses saved chores through an outage and stale write in " +
      view +
      " @phone",
    async ({ page, request, emptyHousehold }) => {
      const url = await household(request, emptyHousehold);
      const schedule = page.getByText("Rehearsal", { exact: true });
      let offline = true;
      await page.route("**/api/task-occurrences?*", (route) =>
        offline ? route.abort() : route.continue(),
      );
      await page.goto(url + "&chores=show&calendarView=" + view);
      const retry = page.getByRole("button", { name: "Retry chores" });
      await expect(retry).toBeVisible();
      await expect(schedule).toBeVisible();
      await failReadsUntilNextClick(page, "/api/task-occurrences");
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
      await failReadsUntilNextClick(page, "/api/task-occurrences");
      offline = false;
      await retry.click();
      await expect(bins(page)).toBeEnabled();
      await page.route(
        "**/api/task-completions?*",
        async (route) => {
          await expect(
            await request.put(
              emptyHousehold + "/api/task-completions?timeZone=America%2FNew_York",
              {
                data: {
                  taskId: "bins",
                  occurrenceKey: "once",
                  partOfDay: null,
                  status: "done",
                  memberId: "sam",
                },
              },
            ),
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
    },
  );

  test(
    "ignores held touch and Space when a shared slot changes on another display in " + view,
    async ({ browserName, page, request, emptyHousehold }) => {
      test.skip(browserName !== "chromium", "Native touch input through Chromium");
      const url = await household(request, emptyHousehold);
      await page.goto(url + "&chores=show&calendarView=" + view);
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
    },
  );
}

test("shares an overdue slot with Today and Tasks during a display change @phone", async ({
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
  const undo = today.getByRole("checkbox", { name: "Undo Collect the mail for Ada", exact: true });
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
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);

  const changes = Promise.withResolvers<void>();
  const members = emptyHousehold + "/api/members";
  const rosterRead = () => page.waitForResponse((r) => r.url() === members && r.ok());
  let offline = true;
  await page.route(members, (route) => (offline ? route.abort() : route.continue()));
  await page.route("**/api/changes", async (route) => {
    await changes.promise;
    await route.continue();
  });

  try {
    await page.goto(url + "&chores=show");
    await expect(page.getByText("Couldn’t load the calendar.")).toBeVisible();
    await expect(page.getByText(/Unknown member/)).toHaveCount(0);
    offline = false;
    await Promise.all([
      rosterRead(),
      page.getByRole("button", { name: "Try again", exact: true }).click(),
    ]);
    await expect(bins(page)).toBeEnabled();

    const readyRefresh = rosterRead();
    changes.resolve();
    await (await readyRefresh).finished();
  } finally {
    changes.resolve();
  }

  offline = true;
  await expect(
    await request.post(members, {
      data: { name: "Jules", id: "jules", colour: "#345678" },
    }),
  ).toBeOK();
  await expect(bins(page)).toBeDisabled();
  await expect(page.getByText("Rehearsal", { exact: true })).toBeVisible();
  await expect(page.getByText(/Showing saved chores/)).toBeVisible();
  await expect(page.getByText(/Some actions need a fresh update/)).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry chores" });
  await expect(retry).toBeEnabled();
  offline = false;
  await Promise.all([rosterRead(), retry.press("Enter")]);
  await expect(page.getByRole("radio", { name: "Jules", exact: true })).toBeVisible();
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
  await failReadsUntilNextClick(page, "/api/task-occurrences");
  await page.unroute("**/api/task-occurrences?*");
  await page.getByRole("button", { name: "Retry chores" }).click();
  await expect(bins(page)).toBeChecked();
  await expect(page.getByText(/Chore saved/)).toHaveCount(0);
});

test("prevents a held Agenda appointment from completing a chore after a refresh @fixed-app", async ({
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

for (const view of ["day", "week"]) {
  test(`jumps to a precise chore time in ${view} beside an appointment without writing @phone @wall`, async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const instant = "2032-03-14T21:37:00Z";
    const url = await household(request, emptyHousehold, instant);
    await expect(
      await request.post(emptyHousehold + "/api/tasks", {
        data: {
          id: "dogs",
          title: "Walk the dog",
          assignees: ["ada", "sam"],
          partsOfDay: [],
          completion: "each",
          position: 1,
          schedule: OnceSchedule.make({ due: UtcValue.make({ value: instant }) }),
        },
      }),
    ).toBeOK();
    const writes: string[] = [];
    page.on("request", (req) => {
      if (
        ["PUT", "DELETE", "POST", "PATCH"].includes(req.method()) &&
        /\/api\/(tasks|task-completions|calendars)/u.test(req.url())
      )
        writes.push(req.method());
    });

    if (page.viewportSize()?.width === 390) await page.setViewportSize({ width: 320, height: 650 });
    await page.goto(url + "&calendarView=" + view + "&chores=show");
    const open = page.getByRole("button", { name: /Open 7 chores for /u, expanded: false });
    const close = page.getByRole("button", { name: /Hide 7 chores for /u, expanded: true });
    const panel = page.getByRole("group", { name: "Calendar chores" });
    await expect(open).toBeVisible();
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await expect(open).not.toHaveAttribute("aria-controls", /.+/u);
    await expect(panel).toHaveCount(0);
    const point = page.getByRole("img", { name: /5:37\sPM.*Walk the dog · Ada, Sam/u });
    await expect(point).toHaveCount(1);
    await open.press("Enter");
    await expect(panel).toBeFocused();
    await expect(close).toHaveAttribute("aria-controls", "calendar-chores-panel");
    await expect(panel).toHaveAttribute("id", "calendar-chores-panel");
    const sam = panel.getByRole("checkbox", { name: /Walk the dog · Sam · 5:37\sPM/u });
    const ada = panel.getByRole("checkbox", { name: /Walk the dog · Ada · 5:37\sPM/u });
    await expect(panel.getByRole("button", { name: "Water the plants" })).toHaveCount(0);
    await expect(ada).toBeVisible();
    await sam.press("Tab");
    const jump = panel.getByRole("button", { name: "Walk the dog" }).last();
    await expect(jump).toBeFocused();
    await expect(jump).toHaveAccessibleDescription(/Sam · 5:37\sPM/u);
    await page.keyboard.press("Enter");
    await expect(point).toBeFocused();
    await expect(point).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        point.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const column = el.parentElement;

          const before = column
            ?.querySelector('[data-calendar-minute="1050"]')
            ?.getBoundingClientRect();

          const after = column
            ?.querySelector('[data-calendar-minute="1080"]')
            ?.getBoundingClientRect();

          if (!before || !after) return false;

          return (
            Math.abs(box.top + box.height / 2 - before.top - ((after.top - before.top) * 7) / 30) <
              1 &&
            Boolean(
              document
                .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
                ?.closest('[data-part="time-slot"]'),
            )
          );
        }),
      )
      .toBe(true);
    const appointment = page.getByRole("button", { name: /, Rehearsal$/u });
    await expect(appointment).toBeVisible();
    await appointment.click();
    const details = page.getByRole("dialog", { name: "Rehearsal", exact: true });
    await expect(details).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(appointment).toBeFocused();
    expect(writes).toEqual([]);
    await sam.press("Space");
    await expect(sam).toBeChecked();
    await expect(ada).not.toBeChecked();
    await expect(sam).toBeFocused();
    await expect(sam).toBeEnabled();
    await expect(panel.getByText(/Sam · 5:37\sPM · Done$/u)).toBeVisible();
    await panel.getByRole("button", { name: "Hide list" }).press("Enter");
    await expect(open).toBeFocused();
    await expect(open).toBeInViewport({ ratio: 1 });
    await expect(open).not.toHaveAttribute("aria-controls", /.+/u);
    expect(
      await open.evaluate((el) => {
        const box = el.getBoundingClientRect();

        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 1));
      }),
    ).toBe(true);
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Show chores" })).toBeChecked();
    await open.click();
    await expect(close).toHaveAttribute("aria-controls", "calendar-chores-panel");
    await expect(panel).toBeFocused();
    await expect(sam).toBeChecked();
    await sam.click();
    await expect(sam).not.toBeChecked();
    expect(writes).toEqual(["PUT", "DELETE"]);
  });
}

test("keeps a keyboard path after resizing and losing a focused chore point in Week @fixed-app", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);

  const task = Schema.decodeUnknownSync(Task)(
    await (await request.get(emptyHousehold + "/api/tasks/bins")).json(),
  );

  const endpoint = emptyHousehold + "/api/tasks/bins";
  await page.setViewportSize({ width: 1179, height: 820 });
  await page.goto(url + "&calendarView=week&chores=show");
  await page.getByRole("button", { name: /Open 5 chores/ }).press("Enter");
  await panelFocused(page);
  const jump = page.getByRole("button", { name: "Take out recycling", exact: true });
  const point = page.getByRole("img", { name: /Take out recycling · Shared · Ada, Sam/ });
  await jump.press("Enter");
  await expect(point).toBeFocused();
  await page.setViewportSize({ width: 320, height: 680 });
  const close = page.getByRole("button", { name: /Hide 5 chores/ });
  await expect(close).toBeFocused();
  await expect(point).toHaveCount(1);
  await page.keyboard.press("Enter");
  const open = page.getByRole("button", { name: /Open 5 chores/ });
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await panelFocused(page);
  await jump.press("Enter");
  await expect(point).toBeFocused();
  await expect(await request.delete(endpoint, { params: { version: task.version } })).toBeOK();
  await expect(point).toHaveCount(0);
  const changed = page.getByRole("button", { name: /Hide 4 chores/ });
  await expect(changed).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Open 4 chores/ })).toBeFocused();
  await expect(page.getByRole("group", { name: "Calendar chores" })).toHaveCount(0);
});

test("distinguishes both 1:10 chores on a fall-back day in the list and point @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await household(request, emptyHousehold);

  for (const hour of ["05", "06"]) {
    await expect(
      await request.post(emptyHousehold + "/api/tasks", {
        data: {
          id: "rounds-" + hour,
          title: "Check the door",
          assignees: [],
          partsOfDay: [],
          completion: "any",
          position: 0,
          schedule: OnceSchedule.make({
            due: UtcValue.make({ value: "2032-11-07T" + hour + ":10:00Z" }),
          }),
        },
      }),
    ).toBeOK();
  }

  await page.goto(emptyHousehold + "/calendar?date=2032-11-07&calendarView=day&chores=show");
  await page.getByRole("button", { name: /Open 2 chores/ }).press("Enter");
  await panelFocused(page);

  const first = page.getByRole("checkbox", {
    name: /Check the door · Up for grabs · 1:10 AM GMT-4/u,
  });

  const second = page.getByRole("checkbox", {
    name: /Check the door · Up for grabs · 1:10 AM GMT-5/u,
  });

  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await page.getByRole("button", { name: "Check the door" }).first().press("Enter");
  const point = page.getByRole("img", { name: /Check the door/ });
  await expect(point).toBeFocused();
  await expect(point).toHaveAccessibleName(
    /1:10\sAM GMT-4 · Check the door · Up for grabs.*1:10\sAM GMT-5 · Check the door · Up for grabs/u,
  );
  await second.click();
  await expect(second).toBeChecked();
  await expect(first).not.toBeChecked();
});

test("returns folded chore feedback to the count without stealing focus on a late retry @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const target = url + "&calendarView=week&chores=show";
  const pattern = "**/api/task-occurrences?*";
  const open = page.getByRole("button", { name: /Open 5 chores/, expanded: false });
  const retry = page.getByRole("button", { name: "Retry chores" });

  for (const move of [false, true]) {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const toggle = page.getByRole("switch", { name: "Show chores" });
    let recovering = false;

    await page.route(pattern, async (r) => {
      if (!recovering) return r.abort();

      started.resolve();
      await gate.promise;
      await r.continue();
    });

    try {
      await page.goto(target);
      await expect(retry).toBeVisible();
      await expect(retry).toBeEnabled();
      recovering = true;
      await retry.press("Enter");
      await started.promise;

      const background = page.waitForRequest(pattern);

      await expect(
        await request.post(emptyHousehold + "/api/members", {
          data: { name: "Peer", id: move ? "peer-b" : "peer-a", colour: "#345678" },
        }),
      ).toBeOK();
      await background;
      await expect(retry).toBeFocused();

      if (move) await toggle.focus();
    } finally {
      gate.resolve();
    }

    await expect(retry).toHaveCount(0);
    await expect(open).toBeVisible();
    await expect(move ? toggle : open).toBeFocused();
    await page.unroute(pattern);
  }

  await open.press("Enter");
  const release = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route("**/api/task-completions?*", async (r) => {
    started.resolve();
    await release.promise;
    await r.abort();
  });

  try {
    await bins(page).press("Space");
    await started.promise;
    await page.getByRole("button", { name: "Hide list" }).press("Enter");
    await expect(open).toBeFocused();
  } finally {
    release.resolve();
  }

  await page.getByRole("button", { name: "Dismiss", exact: true }).press("Enter");
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bins(page)).toBeEnabled();
});

test("keeps a keyboard path when a peer replaces a timed title with an all-day chore @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const endpoint = emptyHousehold + "/api/tasks/bins";
  const task = Schema.decodeUnknownSync(Task)(await (await request.get(endpoint)).json());
  await page.goto(url + "&calendarView=day&chores=show");
  await page.getByRole("button", { name: /Open 5 chores/ }).press("Enter");
  await panelFocused(page);
  const jump = page.getByRole("button", { name: "Take out recycling", exact: true });
  await jump.focus();
  await expect(
    await request.put(endpoint, {
      data: { ...task, schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }) },
    }),
  ).toBeOK();
  await expect(jump).toHaveCount(0);
  await expect(bins(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "Calendar chores" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Hide list" })).toBeFocused();
});

test("opens chores without broken jumps when the calendar list is unavailable @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.route("**/api/calendars", (r) => r.abort());
  await page.goto(url + "&calendarView=day&chores=show");
  await expect(page.getByText("Couldn’t load the calendar.")).toBeVisible();
  const open = page.getByRole("button", { name: /Open .*chores/i, expanded: false });
  await open.press("Enter");
  await expect(bins(page)).toBeEnabled();
  const jump = page.getByRole("button", { name: "Take out recycling", exact: true });
  await expect(jump).toHaveCount(0);
  await page.getByRole("button", { name: "Hide list" }).press("Enter");
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await failReadsUntilNextClick(page, "/api/calendars");
  await page.unroute("**/api/calendars");
  await page.getByRole("button", { name: "Try again", exact: true }).press("Enter");
  await expect(jump).toBeVisible();
  await expect(page.getByRole("button", { name: /Hide 5 chores/, expanded: true })).toBeFocused();
  await jump.press("Enter");
  await expect(page.getByRole("img", { name: /Take out recycling/ })).toBeFocused();
});

test("counts a single overdue chore across the Week breakpoint and resumes Today from its chip @fixed-app", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await household(request, emptyHousehold);
  const due = "2020-03-11T21:37:00Z";
  await expect(
    await request.post(emptyHousehold + "/api/tasks", {
      data: {
        id: "shelves",
        title: "Dust shelves",
        assignees: ["ada", "sam"],
        partsOfDay: ["morning"],
        completion: "any",
        position: 0,
        schedule: OnceSchedule.make({ due: UtcValue.make({ value: due }) }),
      },
    }),
  ).toBeOK();

  const read = await request.get(emptyHousehold + "/api/task-occurrences", {
    params: {
      timeZone,
      from: "2020-03-09T04:00:00Z",
      to: "2020-03-16T04:00:00Z",
      projection: "calendar",
    },
  });

  await expect(read).toBeOK();
  const snapshot = await read.text();
  await page.clock.setFixedTime(new Date("2020-03-14T16:00:00Z"));
  await page.route("**/api/task-occurrences?*", (r) =>
    r.fulfill({ body: snapshot, contentType: "application/json" }),
  );
  await page.setViewportSize({ width: 720, height: 820 });
  await page.goto(emptyHousehold + "/calendar?calendarView=week&chores=show");
  await page.getByRole("button", { name: /Open 1 chore for / }).press("Enter");
  await panelFocused(page);
  const count = page.getByRole("button", { name: /Hide 1 chore for / });
  const scheduled = page.getByRole("checkbox", { name: /Dust shelves/ });
  const wednesday = page.getByRole("radio", { name: /March 11/ });
  const today = page.getByRole("radio", { name: /March 14/ });
  await expect(wednesday).toBeVisible();
  await expect(scheduled).toHaveCount(0);
  await wednesday.press("Space");
  await expect(page).toHaveURL(/date=2020-03-11/);
  await expect(scheduled).toHaveAccessibleName(/Morning · 5:37\sPM · Late/);
  await expect(
    page.getByRole("img", { name: /Dust shelves · Shared · Ada, Sam · Morning/ }),
  ).toHaveCount(1);
  await today.press("Space");
  await expect(page).not.toHaveURL(/date=/);
  await expect(scheduled).toHaveCount(0);
  await page.setViewportSize({ width: 719, height: 820 });
  await expect(wednesday).toHaveCount(0);
  await expect(count).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Carried forward" }).getByRole("checkbox"),
  ).toHaveAccessibleName(/Dust shelves.*Due Wed, Mar 11/);
  await expect(scheduled).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Dust shelves", exact: true })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Dust shelves/ })).toHaveCount(0);
  await page.setViewportSize({ width: 720, height: 820 });
  await expect(wednesday).toBeVisible();
  await expect(count).toBeVisible();
  await expect(scheduled).toHaveCount(0);
});

test("recovers focus when a peer removes a missed chore with a jump but no completion action @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await household(request, emptyHousehold);
  const endpoint = emptyHousehold + "/api/tasks";

  const created = await request.post(endpoint, {
    data: {
      id: "rounds",
      title: "Evening rounds",
      assignees: [],
      completion: "any",
      partsOfDay: [],
      position: 0,
      schedule: RepeatingSchedule.make({
        start: UtcValue.make({ value: "2020-03-11T21:37:00Z" }),
        rrule: { freq: "DAILY", count: 2 },
      }),
    },
  });

  await expect(created).toBeOK();
  const task = Schema.decodeUnknownSync(Task)(await created.json());
  await page.goto(emptyHousehold + "/calendar?date=2020-03-11&calendarView=day&chores=show");
  await page.getByRole("button", { name: /Open 1 chore for / }).press("Enter");
  await panelFocused(page);
  const jump = page.getByRole("button", { name: "Evening rounds", exact: true });
  await expect(page.getByRole("checkbox", { name: /Evening rounds.*Missed/ })).toBeDisabled();
  await jump.focus();
  await expect(
    await request.delete(endpoint + "/rounds", { params: { version: task.version } }),
  ).toBeOK();
  await expect(jump).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Calendar chores" })).toBeFocused();
});

test("keeps a folded chore retry focused while the calendar list is still loading @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const release = Promise.withResolvers<void>();
  const pattern = "**/api/task-occurrences?*";
  await page.route("**/api/calendars", async (route) => {
    await release.promise;
    await route.continue();
  });
  await page.route(pattern, (route) => route.abort());

  try {
    await page.goto(url + "&calendarView=day&chores=show");
    const retry = page.getByRole("button", { name: "Retry chores" });
    await expect(retry).toBeVisible();
    await failReadsUntilNextClick(page, "/api/task-occurrences");
    await page.unroute(pattern);
    await retry.press("Enter");
    await expect(retry).toHaveCount(0);
    await expect(page.getByText("Loading calendar…")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open chores", expanded: false })).toBeFocused();
  } finally {
    release.resolve();
  }

  await expect(page.getByRole("button", { name: /Open 5 chores/, expanded: false })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bins(page)).toBeEnabled();
});

test("counts scheduled slots in Month and opens the correct Agenda for a live update @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  const reads: URL[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/task-occurrences?")) reads.push(new URL(r.url()));
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(url + "&calendarView=month");
  const month = page.getByRole("region", { name: "Calendar month", exact: true });
  const date = month.getByRole("button", { name: /March 14, 2032, 1 event/ });
  await expect(date).toBeVisible();
  expect(reads).toHaveLength(0);
  const toggle = page.getByRole("switch", { name: "Show chores" });
  await toggle.tap();
  await expect(date).toHaveAccessibleDescription("0 of 5 chores done");
  await expect(date).toContainText("0/5");
  await expect(month.getByRole("button", { name: /March 15, 2032/ })).toHaveAccessibleDescription(
    "No events. No chores scheduled",
  );
  expect(reads[0]?.searchParams.get("from")).toBe("2032-02-29T05:00:00Z");
  expect(reads[0]?.searchParams.get("to")).toBe("2032-04-04T04:00:00Z");
  await page.getByRole("radio", { name: "Sam", exact: true }).click();
  const filtered = month.getByRole("button", { name: /March 14, 2032/ });
  await expect(filtered).toHaveAccessibleDescription("No events. 0 of 3 chores done");
  await filtered.press("Enter");
  await expect(page.getByRole("radio", { name: "Agenda", exact: true })).toBeChecked();
  await expect(toggle).toBeChecked();
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  await bins(page).tap();
  await expect(bins(page)).toHaveAccessibleName(/Done by Sam/);
  await page.getByRole("radio", { name: "Month", exact: true }).click();
  await expect(filtered).toHaveAccessibleDescription("No events. 1 of 3 chores done");
  const peer = await page.context().newPage();
  await peer.goto(url + "&chores=show");
  await expect(bins(peer)).toBeChecked();
  await bins(peer).click();
  await expect(filtered).toHaveAccessibleDescription("No events. 0 of 3 chores done");
  await peer.close();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(filtered).toHaveCount(0);
  await expect(month.getByText("0/3", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(filtered).toHaveAccessibleDescription("No events. 0 of 3 chores done");
  await toggle.tap();
  await expect(filtered).toHaveAccessibleDescription("");
});

test("keeps the Month date and appointment available when chore counts fail @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.route("**/api/task-occurrences?*", (route) => route.abort());
  await page.goto(url + "&calendarView=month&chores=show");
  const month = page.getByRole("region", { name: "Calendar month", exact: true });
  const retry = month.getByRole("button", { name: "Retry chores" });
  const date = month.getByRole("button", { name: /March 14, 2032, 1 event/ });
  await expect(retry).toBeVisible();
  await expect(date).toBeEnabled();
  await expect(date).toHaveAccessibleDescription("");
  await failReadsUntilNextClick(page, "/api/task-occurrences");
  await page.unroute("**/api/task-occurrences?*");
  await retry.press("Enter");
  await expect(date).toHaveAccessibleDescription("0 of 5 chores done");
  await expect(month).toBeFocused();
  await date.tap();
  await expect(page.getByText("Rehearsal", { exact: true })).toBeVisible();
  await expect(bins(page)).toBeVisible();
});

test("keeps a pressed Month date steady while mixed chore counts arrive @fixed-app", async ({
  page,
  request,
  emptyHousehold,
  browserName,
}) => {
  const url = await household(request, emptyHousehold);
  const api = emptyHousehold + "/api";

  for (const [date, total, done] of [
    ["2032-03-08", 22, 20],
    ["2032-03-15", 12, 10],
    ["2032-03-16", 1, 1],
  ] as const) {
    for (let i = 0; i < total; i++) {
      const taskId = date + "-" + i;
      await expect(
        await request.post(api + "/tasks", {
          data: {
            id: taskId,
            title: "Tidy " + i,
            completion: "any",
            assignees: [],
            partsOfDay: [],
            position: i,
            schedule: OnceSchedule.make({ due: DateValue.make({ value: date }) }),
          },
        }),
      ).toBeOK();

      if (i < done)
        await expect(
          await request.put(api + "/task-completions?timeZone=America%2FNew_York", {
            data: {
              taskId,
              occurrenceKey: "once",
              partOfDay: null,
              status: "done",
              memberId: null,
            },
          }),
        ).toBeOK();
    }
  }

  await expect(
    await request.post(api + "/calendars/home/events", {
      data: {
        event: {
          calendarId: "home",
          uid: "show",
          title: "Show",
          start: UtcValue.make({ value: "2032-03-17T14:00:00Z" }),
        },
        overrides: [],
      },
    }),
  ).toBeOK();

  const date = (n: number) =>
    page.getByRole("button", { name: new RegExp("March " + n + ", 2032") });

  for (const [raised, eventsFirst] of [
    [false, true],
    [true, true],
    [true, false],
  ] as const) {
    const pattern = eventsFirst ? "**/api/task-occurrences?*" : "**/api/occurrences?*";
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    await page.route(pattern, async (route) => {
      started.resolve();
      await gate.promise;
      await route.continue();
    });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(url + "&calendarView=month&chores=show" + (raised ? "&density=wall" : ""));

    if (raised) await page.addStyleTag({ content: "html {font-size:24px !important}" });

    const lower = date(30);
    const input = browserName === "chromium" ? await page.context().newCDPSession(page) : null;

    try {
      await started.promise;

      if (eventsFirst) await expect(date(17)).toHaveAccessibleName(/1 event/);
      else {
        await expect(date(15)).toHaveAccessibleDescription("10 of 12 chores done");
        await expect(date(17)).toHaveAccessibleDescription("No chores scheduled");
        await expect(date(17)).not.toHaveAccessibleName(/event/);
      }

      await page.evaluate(() => document.fonts.ready);
      await lower.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const before = await lower.boundingBox();

      if (!before) throw new Error("No March 30 target");

      const point = {
        x: before.x + before.width / 2,
        y: before.y + (raised ? 6 : before.height - 5),
      };

      if (input)
        await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      }

      await expect(
        page.getByText(eventsFirst ? "Loading chores…" : "Loading events…", { exact: true }),
      ).toBeVisible();
      expect(
        await lower.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point),
      ).toBe(true);
      gate.resolve();
      await expect(date(17)).toHaveAccessibleName(/1 event/);
      await expect(date(8)).toHaveAccessibleDescription("No events. 20 of 22 chores done");
      await expect(date(15)).toHaveAccessibleDescription("No events. 10 of 12 chores done");
      await expect(date(16)).toHaveAccessibleDescription("No events. 1 of 1 chore done");
      await expect(date(17)).toHaveAccessibleDescription("No chores scheduled");
      await expect(date(18)).toHaveAccessibleDescription("No events. No chores scheduled");
      const after = await lower.boundingBox();

      if (!after) throw new Error("March 30 target disappeared");
      expect(Math.abs(before.y - after.y)).toBeLessThan(1);
      expect(
        await lower.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point),
      ).toBe(true);

      if (input)
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();
      await expect(page.getByRole("radio", { name: "Agenda", exact: true })).toBeChecked();
      await expect(page).toHaveURL(/date=2032-03-30/);
    } finally {
      gate.resolve();
      await input?.detach();
      await page.unroute(pattern);
    }
  }

  await page.goto(url + "&calendarView=month&density=wall");
  await page.addStyleTag({ content: "html {font-size:24px !important}" });

  for (const show of [false, true]) {
    if (show) await page.getByRole("switch", { name: "Show chores" }).tap();

    if (show) await expect(date(15)).toHaveAccessibleDescription("No events. 10 of 12 chores done");

    if (show) {
      const mixed = await date(15).getByText("10/12", { exact: true }).boundingBox();
      const single = await date(16).getByText("1/1", { exact: true }).boundingBox();

      if (mixed === null || single === null) throw new Error("Expected both chore fractions");
      expect(Math.abs(mixed.y - single.y)).toBeLessThan(1);
      expect(Math.abs(mixed.height - single.height)).toBeLessThan(1);
      expect(mixed.width).toBeLessThanOrEqual((await date(15).boundingBox())?.width ?? 0);
    }

    const weekDay = date(16).getByText("Tue", { exact: true });
    await expect(weekDay).toBeVisible();
    expect(
      await weekDay.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().bottom <=
            (el.nextElementSibling?.getBoundingClientRect().top ?? 0) + 1,
      ),
    ).toBe(true);
  }
});

test("rejects a Month press that changes dates on a chore failure or recovery @fixed-app", async ({
  page,
  request,
  emptyHousehold,
  browserName,
}) => {
  const url = await household(request, emptyHousehold);
  await page.setViewportSize({ width: 320, height: 440 });
  const input = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  const retry = page.getByRole("button", { name: "Retry chores" });
  const date = page.getByRole("button", { name: /March 16, 2032/ });
  const pattern = "**/api/task-occurrences?*";

  for (const recovery of [false, true]) {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    let held = !recovery;

    await page.route(pattern, async (route) => {
      if (!held) return route.abort();
      started.resolve();
      await gate.promise;

      return recovery ? route.continue() : route.abort();
    });

    try {
      await page.goto(url + "&calendarView=month&chores=show");
      await page.addStyleTag({ content: "* { overflow-anchor: none !important }" });

      if (recovery) {
        await expect(retry).toBeVisible();
        held = true;
        await retry.press("Enter");
      }

      await started.promise;
      await expect(page.getByRole("button", { name: /March 14, 2032, 1 event/ })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      const point = await date.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        window.scrollBy(0, rect.y + rect.height / 2 - 275);

        return { x: rect.x + rect.width / 2, y: 275 };
      });

      const hit = () =>
        page.evaluate(
          (p) => document.elementFromPoint(p.x, p.y)?.closest("button")?.ariaLabel,
          point,
        );

      expect(await hit()).toMatch(/March 16, 2032/);

      if (input)
        await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      }

      gate.resolve();

      if (recovery) await expect(date).toHaveAccessibleDescription(/No chores scheduled/);
      else await expect(retry).toBeVisible();

      expect(await hit()).toMatch(/March (?!16,)\d+, 2032/);

      if (input)
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();

      await page.getByRole("button", { name: "Jump to date" }).tap();
      await expect(page.getByRole("dialog", { name: "Jump to date" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("radio", { name: "Month", exact: true })).toBeChecked();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await date.getByText("16", { exact: true }).tap();
      await expect(page.getByRole("radio", { name: "Agenda", exact: true })).toBeChecked();
      await expect(page).toHaveURL(/date=2032-03-16/);
    } finally {
      gate.resolve();
      await page.unroute(pattern);
    }
  }

  await input?.detach();
});

test("counts skipped, missed and overdue slots only on their scheduled Month dates @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const api = emptyHousehold + "/api";
  const due = DateValue.make({ value: "2020-03-11" });

  for (const [id, schedule] of [
    ["overdue", OnceSchedule.make({ due })],
    ["skipped", OnceSchedule.make({ due })],
    ["missed", RepeatingSchedule.make({ start: due, rrule: { freq: "DAILY", count: 2 } })],
    ["outside", OnceSchedule.make({ due: DateValue.make({ value: "2020-01-01" }) })],
  ] as const) {
    await expect(
      await request.post(api + "/tasks", {
        data: {
          id,
          title: id,
          completion: "any",
          assignees: [],
          partsOfDay: [],
          position: 0,
          schedule,
        },
      }),
    ).toBeOK();
  }

  await expect(
    await request.put(api + "/task-completions?timeZone=Pacific%2FHonolulu", {
      data: {
        taskId: "skipped",
        occurrenceKey: "once",
        partOfDay: null,
        status: "skipped",
        memberId: null,
      },
    }),
  ).toBeOK();

  await page.goto(emptyHousehold + "/calendar?calendarView=month&date=2020-03-11&chores=show");
  await expect(page.getByRole("button", { name: /March 11, 2020/ })).toHaveAccessibleDescription(
    "No events. 0 of 3 chores done",
  );
  await expect(page.getByRole("button", { name: /March 12, 2020/ })).toHaveAccessibleDescription(
    "No events. 0 of 1 chore done",
  );
  await page.goto(emptyHousehold + "/calendar?calendarView=month&chores=show");
  const today = page.getByRole("gridcell", { selected: true }).getByRole("button");
  await expect(today).toHaveAccessibleDescription("No events. No chores scheduled");
  await today.tap();
  const carried = page.getByRole("list", { name: "Carried forward" });
  await expect(carried.getByRole("checkbox", { name: /overdue/ })).toBeEnabled();
  await expect(carried.getByRole("checkbox", { name: /outside/ })).toBeEnabled();
  await expect(carried.getByRole("checkbox", { disabled: false })).toHaveCount(2);
  await expect(carried.getByRole("checkbox", { name: /missed/ })).toHaveCount(0);
});

test("groups People chores by slot and puts shared work in one column @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.goto(url + "&calendarView=people");
  const people = page.getByRole("region", { name: "Calendar people" });
  const column = (name: string) => people.getByRole("region", { name, exact: true });
  const ada = column("Ada");
  const sam = column("Sam");
  const shared = column("Shared / unassigned");
  const toggle = page.getByRole("switch", { name: "Show chores" });
  const event = shared.getByRole("button", { name: /Rehearsal/ });
  await expect(event).toBeVisible();
  await expect(people.getByRole("checkbox")).toHaveCount(0);
  await toggle.tap();
  await expect(ada.getByRole("checkbox")).toHaveCount(2);
  await expect(sam.getByRole("checkbox")).toHaveCount(2);
  await expect(shared.getByRole("checkbox")).toHaveCount(1);
  await expect(shared.getByRole("checkbox")).toHaveAccessibleName(
    /Take out recycling · Shared · Ada, Sam/,
  );
  const morning = sam.getByRole("checkbox", { name: /Sam · Morning/ });
  await morning.press("Space");
  await expect(morning).toBeChecked();
  await expect(morning).toBeFocused();
  await expect(ada.getByRole("checkbox", { name: /Ada · Morning/ })).not.toBeChecked();
  await expect(sam.getByRole("checkbox", { name: /Sam · Evening/ })).not.toBeChecked();
  await morning.tap();
  await expect(morning).not.toBeChecked();
  await event.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Rehearsal");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("radio", { name: "Sam", exact: true }).tap();
  await expect(ada).toHaveCount(0);
  await expect(morning).toBeEnabled();
  await expect(event).toHaveCount(0);
  await expect(shared.getByText("No events scheduled.")).toHaveCount(0);
  await expect(shared.getByRole("checkbox")).toHaveCount(1);
  await shared.getByRole("checkbox").tap();
  await expect(bins(page)).toHaveAccessibleName(/Done by Sam/);
  await page.getByRole("radio", { name: "Agenda", exact: true }).tap();
  await expect(bins(page)).toBeChecked();
  await expect(bins(page)).toHaveAccessibleName(/Done by Sam/);
  await page.getByRole("radio", { name: "People", exact: true }).tap();
  await expect(shared.getByRole("checkbox")).toBeChecked();
  await shared.getByRole("checkbox").press("Space");
  await expect(bins(page)).not.toBeChecked();
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByText("No chores scheduled.")).toBeVisible();
  await expect(people.getByRole("checkbox")).toHaveCount(0);
});

test("keeps People appointment and chore failures separate, including an empty household @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = emptyHousehold + "/calendar?date=" + day + "&calendarView=people&chores=show";
  let eventsDown = true;
  let choresDown = false;
  await page.route("**/api/occurrences?*", (route) =>
    eventsDown ? route.abort() : route.continue(),
  );
  await page.route("**/api/task-occurrences?*", (route) =>
    choresDown ? route.abort() : route.continue(),
  );
  await page.goto(url);
  const people = page.getByRole("region", { name: "Calendar people" });
  const retry = people.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(page.getByText("No chores scheduled.")).toBeVisible();
  await expect(people.getByText("No events scheduled.")).toHaveCount(0);
  eventsDown = false;
  await retry.click();
  await expect(people.getByText("No events scheduled.")).toBeVisible();
  await household(request, emptyHousehold);
  eventsDown = true;
  await page.reload();
  await expect(retry).toBeVisible();
  await expect(bins(page)).toBeEnabled();
  await expect(people.getByText("No events scheduled.")).toHaveCount(0);
  await bins(page).press("Space");
  await expect(bins(page)).toBeChecked();
  eventsDown = false;
  choresDown = true;
  await page.reload();
  const retryChores = page.getByRole("button", { name: "Retry chores" });
  await expect(retryChores).toBeVisible();
  const event = people.getByRole("button", { name: /Rehearsal/ });
  await event.click();
  await expect(page.getByRole("dialog")).toContainText("Rehearsal");
  await page.keyboard.press("Escape");
  await expect(event).toBeFocused();
  choresDown = false;
  await retryChores.press("Enter");
  await expect(bins(page)).toBeChecked();
  await expect(page.getByRole("group", { name: "People schedule" })).toBeFocused();
});

test("protects held People appointments when delayed chores move the next tap target @fixed-app", async ({
  browserName,
  page,
  request,
  emptyHousehold,
}) => {
  test.skip(browserName !== "chromium", "Native touch input through Chromium");
  await page.setViewportSize({ width: 320, height: 750 });
  const api = emptyHousehold + "/api";
  await expect(
    await request.post(api + "/calendars", {
      data: {
        value: { id: "home", name: "Home", timeZone, colour: "#326845" },
        ownerId: null,
        source: "local",
      },
    }),
  ).toBeOK();

  for (const [title, hour] of [
    ["Rehearsal", "13"],
    ["Art", "15"],
    ["Dinner", "18"],
  ]) {
    await expect(
      await request.post(api + "/calendars/home/events", {
        data: {
          event: {
            uid: title,
            title,
            calendarId: "home",
            start: UtcValue.make({ value: day + "T" + hour + ":00:00Z" }),
          },
          overrides: [],
        },
      }),
    ).toBeOK();
  }

  await expect(
    await request.post(api + "/tasks", {
      data: {
        id: "bins",
        title: "Take out recycling",
        completion: "any",
        assignees: [],
        partsOfDay: [],
        position: 0,
        schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }),
      },
    }),
  ).toBeOK();
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/task-completions?")) writes.push(r.method());
  });
  const input = await page.context().newCDPSession(page);
  const first = page.getByRole("button", { name: /Rehearsal/ });
  const second = page.getByRole("button", { name: /Art/ });
  const dialog = page.getByRole("dialog");

  try {
    for (const [initial, landed] of [
      [first, bins(page)],
      [second, first],
    ] as const) {
      const gate = Promise.withResolvers<void>();
      const pattern = "**/api/task-occurrences?*";
      await page.route(pattern, async (route) => {
        await gate.promise;
        await route.continue();
      });

      try {
        await page.goto(
          emptyHousehold + "/calendar?date=" + day + "&calendarView=people&chores=show",
        );
        await first.waitFor();
        await page.evaluate(() => document.fonts.ready);
        await first.evaluate((el) => el.scrollIntoView({ block: "center" }));

        const point = await initial.evaluate((el) => {
          const box = el.getBoundingClientRect();

          return { x: box.left + 12, y: box.top + 36 };
        });

        const containsPoint = (target: typeof first) =>
          target.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point);

        expect(await containsPoint(initial)).toBe(true);
        await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        gate.resolve();
        await expect(bins(page)).toHaveAccessibleName(/Up for grabs/);
        await expect.poll(() => containsPoint(landed)).toBe(true);
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(dialog).toBeHidden();
        await expect(bins(page)).not.toBeChecked();
        await initial.tap();
        await expect(dialog).toContainText(initial === first ? "Rehearsal" : "Art");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        expect(writes).toEqual([]);
      } finally {
        gate.resolve();
        await page.unroute(pattern);
      }
    }
  } finally {
    await input.detach();
  }

  await bins(page).tap();
  await expect(bins(page)).toBeChecked();
  expect(writes).toEqual(["PUT"]);
});

test("keeps new personal chores visible and read-only during a People roster outage @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.goto(url + "&calendarView=people&chores=show");
  await expect(bins(page)).toBeEnabled();
  await page.route("**/api/members", (route) => route.abort());
  await expect(
    await request.post(emptyHousehold + "/api/members", {
      data: { name: "Jules", id: "jules", colour: "#345678" },
    }),
  ).toBeOK();
  await expect(bins(page)).toBeDisabled();
  await expect(
    await request.post(emptyHousehold + "/api/tasks", {
      data: {
        id: "post",
        title: "Collect the mail",
        assignees: ["jules"],
        completion: "each",
        partsOfDay: [],
        schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }),
        position: 0,
      },
    }),
  ).toBeOK();
  const mail = page.getByRole("checkbox", { name: /Collect the mail/ });
  await expect(mail).toBeDisabled();
  await expect(mail).toHaveAccessibleName(/Unknown member/);
  const shared = page.getByRole("region", { name: "Shared / unassigned" });
  await expect(shared.getByRole("checkbox")).toHaveCount(1);
  await failReadsUntilNextClick(page, "/api/members");
  await page.unroute("**/api/members");
  await page.getByRole("button", { name: "Retry chores" }).press("Enter");
  await expect(mail).toHaveAccessibleName(/Collect the mail · Jules/);
  await expect(mail).toBeEnabled();
  await expect(page.getByRole("group", { name: "People schedule" })).toBeFocused();
});

test("keeps keyboard focus when People recovers the calendar list @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await household(request, emptyHousehold);
  await page.route("**/api/calendars", (r) => r.abort());
  await page.goto(url + "&calendarView=people&chores=show");
  await expect(page.getByText("Couldn’t load the calendar.")).toBeVisible();
  await expect(bins(page)).toBeEnabled();
  await bins(page).focus();
  await page.unroute("**/api/calendars");
  await expect(
    await request.post(emptyHousehold + "/api/members", {
      data: { name: "Jules", id: "jules", colour: "#345678" },
    }),
  ).toBeOK();
  await expect(page.getByRole("button", { name: /Rehearsal/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "People schedule" })).toBeFocused();
  await expect(bins(page)).not.toBeChecked();
});

test("carries unfinished People slots once under each owner and once for shared work @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await household(request, emptyHousehold);

  for (const completion of ["each", "any"]) {
    await expect(
      await request.post(emptyHousehold + "/api/tasks", {
        data: {
          id: completion,
          title: completion === "each" ? "Return books" : "Collect the mail",
          assignees: ["ada", "sam"],
          completion,
          partsOfDay: [],
          schedule: OnceSchedule.make({ due: DateValue.make({ value: "2020-05-03" }) }),
          position: 0,
        },
      }),
    ).toBeOK();
  }

  await page.goto(emptyHousehold + "/calendar?calendarView=people&chores=show");

  const carried = (name: string) =>
    page
      .getByRole("region", { name, exact: true })
      .getByRole("list", { name: "Carried forward" })
      .getByRole("checkbox");

  await expect(carried("Ada")).toHaveAccessibleName(/Return books · Ada · Due Sun, May 3/);
  await expect(carried("Sam")).toHaveAccessibleName(/Return books · Sam · Due Sun, May 3/);
  await expect(carried("Shared / unassigned")).toHaveAccessibleName(
    /Collect the mail · Shared · Ada, Sam · Due Sun, May 3/,
  );
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByText("No chores scheduled.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Carried forward" })).toHaveCount(0);
});

test("fits the People retry label on a narrow wall with enlarged text @fixed-app", async ({
  page,
  emptyHousehold,
}) => {
  await page.setViewportSize({ width: 320, height: 790 });
  await page.route("**/api/task-occurrences?*", (route) => route.abort());
  await page.goto(emptyHousehold + "/calendar?calendarView=people&chores=show&density=wall");
  await page.addStyleTag({ content: "html { font-size: 24px !important }" });

  const retry = page
    .getByRole("group", { name: "People schedule" })
    .getByRole("button", { name: "Retry chores" });

  await expect(retry).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const lines = await retry.evaluate((el) => {
    const label = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();

    if (!label) throw new Error("Missing button text");
    const word = document.createRange();
    word.selectNodeContents(label);
    word.setStart(label, "Retry ".length);

    return word.getClientRects().length;
  });

  expect(lines).toBe(1);
});

test("keeps focus on People retry when a pending completion also fails @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await page.setViewportSize({ width: 320, height: 790 });
  const url = await household(request, emptyHousehold);
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/task-completions?*", async (route) => {
    await gate.promise;
    await route.abort();
  });
  await page.goto(url + "&calendarView=people&chores=show&density=wall");
  await page.addStyleTag({ content: "html { font-size:24px !important }" });
  await page.evaluate(() => document.fonts.ready);
  const schedule = page.getByRole("group", { name: "People schedule" });
  const retry = schedule.getByRole("button", { name: "Retry chores" });

  try {
    await expect(schedule.getByRole("checkbox", { name: /Take out recycling/ })).toBeEnabled();
    const started = page.waitForRequest("**/api/task-completions?*");
    await bins(page).press("Space");
    await started;
    await page.route("**/api/task-occurrences?*", (r) => r.abort());
    await expect(
      await request.post(emptyHousehold + "/api/members", {
        data: { name: "Jules", id: "jules", colour: "#345678" },
      }),
    ).toBeOK();
    await expect(retry).toBeVisible();
    await expect(schedule.getByRole("region", { name: "Jules" })).toBeVisible();
    await expect(page.getByText(/^Can’t reach the server/)).toBeVisible();
    await retry.focus();
    await expect(retry).toBeFocused();
    await expect(retry).toBeInViewport({ ratio: 1 });
  } finally {
    gate.resolve();
  }

  await expect(schedule.getByText(/Couldn’t confirm the change/)).toBeVisible();
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  await failReadsUntilNextClick(page, "/api/task-occurrences");
  await page.unroute("**/api/task-occurrences?*");
  await page.keyboard.press("Enter");
  await expect(bins(page)).toBeEnabled();
  await expect(schedule).toBeFocused();
});
