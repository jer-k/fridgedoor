import { randomUUID } from "node:crypto";
import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import { Schema } from "effect";
import { ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { Member } from "../../packages/domain/src/members.ts";
import {
  OnceSchedule,
  TaskCompletionGuard,
  VersionedTaskOccurrence,
  VersionedTaskRoutine,
} from "../../packages/domain/src/tasks.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";
import { settledBoard } from "../support/settled-board.ts";
import { settledSheet } from "../support/settled-sheet.ts";

async function addHouseholdMember(request: APIRequestContext, origin = "") {
  const id = randomUUID();
  const name = `Housemate ${id.slice(0, 8)}`;

  const response = await request.post(`${origin}/api/members`, {
    data: { id, name, colour: "#27634c" },
  });

  expect(response.ok()).toBe(true);

  return { id, name };
}

test("finishes, undoes and skips tasks, switches views and receives live changes @landscape", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const api = `${emptyHousehold}/api`;
  const id = randomUUID();
  const title = `Brush teeth ${id.slice(0, 8)}`;
  const member = `Ada ${id.slice(0, 8)}`;
  const memberId = `member-${id}`;

  const task = {
    id: `task-${id}`,
    title,
    icon: "🪥",
    assignees: [memberId],
    completion: "any",
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
    schedule: { _tag: "Once" },
    partsOfDay: ["morning"],
    position: 0,
  };

  expect(
    (
      await request.post(`${api}/members`, {
        data: { id: memberId, name: member, colour: "#33875e" },
      })
    ).ok(),
  ).toBe(true);
  expect((await request.post(`${api}/tasks`, { data: task })).ok()).toBe(true);
  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";

  await page.goto(`${emptyHousehold}/tasks?view=by-person${density}`);

  const toggle = page.getByRole("checkbox", {
    name: `Mark ${title} done for ${member}`,
    exact: true,
  });

  const undo = page.getByRole("checkbox", { name: `Undo ${title} for ${member}`, exact: true });
  await expect(toggle).toBeVisible();
  await toggle.tap();
  await expect(undo).toHaveAttribute("aria-checked", "true");
  await settledBoard(page);

  const [occurrencesRead] = await Promise.all([
    page.waitForRequest((request) => request.url().startsWith(`${api}/task-occurrences?`)),
    page.waitForResponse((response) => response.url() === `${api}/changes` && response.ok()),
    page.reload(),
  ]);

  await expect(undo).toBeVisible();

  const row = page.getByRole("listitem").filter({ hasText: title });

  expect(await (await request.get(occurrencesRead.url())).json()).toContainEqual(
    expect.objectContaining({
      taskId: task.id,
      slots: [expect.objectContaining({ status: "done", completedBy: memberId })],
    }),
  );

  await undo.tap();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await settledBoard(page);
  await page.getByRole("button", { name: `Actions for ${title} for ${member}` }).tap();

  const skipStartedAt = Temporal.Instant.fromEpochMilliseconds(Date.now());

  const [skipped] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().startsWith(`${api}/task-completions?`) &&
        response.request().method() === "PUT",
    ),
    page.getByRole("menuitem", { name: "Skip", exact: true }).tap(),
  ]);

  const skipFinishedAt = Temporal.Instant.fromEpochMilliseconds(Date.now());

  expect(skipped.status()).toBe(200);
  expect(await skipped.json()).toEqual({
    taskId: task.id,
    occurrenceKey: "once",
    partOfDay: "morning",
    memberId,
    status: "skipped",
  });
  await expect(toggle).toBeDisabled();
  await expect(row.getByText("Skipped")).toBeVisible();

  const timeZone = new URL(skipped.url()).searchParams.get("timeZone");

  if (timeZone === null)
    throw new Error("Expected the Skip request to include the board time zone");

  const from = skipStartedAt.toZonedDateTimeISO(timeZone).startOfDay().toInstant();

  const to = skipFinishedAt
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .add({ days: 1 })
    .toZonedDateTime(timeZone)
    .toInstant();

  const saved = await request.get(`${api}/task-occurrences`, {
    params: { timeZone, from: from.toString(), to: to.toString() },
  });

  expect(saved.ok()).toBe(true);
  expect(await saved.json()).toContainEqual(
    expect.objectContaining({
      taskId: task.id,
      occurrenceKey: "once",
      partOfDay: "morning",
      slots: [
        expect.objectContaining({ memberId: null, completedBy: memberId, status: "skipped" }),
      ],
    }),
  );

  await page.getByRole("button", { name: /^Board view:/ }).tap();
  await page.getByRole("menuitemradio", { name: "By time of day" }).tap();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "by-time-of-day" &&
      (!density || url.searchParams.get("density") === "wall"),
  );
  await expect(page.getByRole("heading", { name: "Morning", exact: true })).toBeVisible();
  await expect(row.getByText(member, { exact: true })).toBeVisible();

  const liveTitle = `Pack lunch ${id.slice(0, 8)}`;
  const liveTask = page.getByRole("button", { name: liveTitle, exact: true });
  await expect(liveTask).toHaveCount(0);
  expect(
    (
      await request.post(`${api}/tasks`, {
        data: { ...task, title: liveTitle, id: `live-${id}`, partsOfDay: ["afternoon"] },
      })
    ).ok(),
  ).toBe(true);
  await expect(liveTask).toBeVisible();
});

test("refetches tasks created while the SSE connection was down", async ({ page, request }) => {
  let attempts = 0;
  const reconnect = Promise.withResolvers<void>();

  await page.route("**/api/changes", async (route) => {
    attempts++;

    if (attempts === 1) {
      await route.abort();

      return;
    }

    await reconnect.promise;
    await route.continue();
  });

  try {
    await addHouseholdMember(request);
    await page.goto("/tasks");
    await expect(page.getByRole("button", { name: "Add task", exact: true })).toBeEnabled();

    const id = randomUUID();
    const title = `Offline chore ${id.slice(0, 8)}`;

    await expect.poll(() => attempts).toBeGreaterThanOrEqual(2);
    expect(
      (
        await request.post("/api/tasks", {
          data: {
            id,
            title,
            assignees: [],
            completion: "any",
            // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
            schedule: { _tag: "Once" },
            partsOfDay: [],
            position: 0,
          },
        })
      ).ok(),
    ).toBe(true);
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    reconnect.resolve();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  } finally {
    reconnect.resolve();
  }
});

async function failTaskOccurrenceReads(page: Page, api: string) {
  const occurrences = `${api}/task-occurrences?*`;
  await page.route(occurrences, (route) => route.fulfill({ status: 500 }));

  return () => page.unroute(occurrences);
}

test.describe("task board read recovery", () => {
  const task = {
    id: "pack-lunches",
    title: "Pack lunches",
    assignees: ["ada"],
    completion: "each",
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
    schedule: { _tag: "Once" },
    partsOfDay: [],
    position: 0,
  };

  test.beforeEach(async ({ page, request, emptyHousehold }) => {
    const api = `${emptyHousehold}/api`;
    const member = { id: "ada", name: "Ada", colour: "#27634c" };
    await expect(await request.post(`${api}/members`, { data: member })).toBeOK();
    await expect(await request.post(`${api}/tasks`, { data: task })).toBeOK();
    await Promise.all([
      page.waitForResponse((response) => response.url() === `${api}/changes` && response.ok()),
      page.goto(`${emptyHousehold}/tasks?view=by-person`),
    ]);
    await expect(page.getByRole("button", { name: task.title, exact: true })).toBeVisible();
  });

  for (const recovery of ["manual Retry", "an SSE update"]) {
    test(`keeps a stale task menu closed after ${recovery}`, async ({
      page,
      request,
      emptyHousehold,
    }) => {
      const api = `${emptyHousehold}/api`;
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.url().startsWith(`${api}/`) && !["GET", "HEAD"].includes(request.method()))
          writes.push(request.url());
      });

      const actions = page.getByRole("button", { name: `Actions for ${task.title} for Ada` });
      const menu = page.getByRole("menu");
      const skip = menu.getByRole("menuitem", { name: "Skip", exact: true });
      await actions.tap();
      await expect(skip).toBeVisible();

      const allowReads = await failTaskOccurrenceReads(page, api);
      await addHouseholdMember(request, emptyHousehold);
      const retry = page.getByRole("button", { name: "Retry", exact: true });
      await expect(retry).toBeVisible();
      await expect(menu).toHaveCount(0);

      const [completed] = await Promise.all([
        request.put(`${api}/task-completions?timeZone=UTC`, {
          data: {
            taskId: task.id,
            occurrenceKey: "once",
            partOfDay: null,
            memberId: "ada",
            status: "done",
          },
        }),
        page.waitForResponse(
          (response) =>
            response.url().startsWith(`${api}/task-occurrences?`) && response.status() === 500,
        ),
      ]);

      await expect(completed).toBeOK();

      if (recovery === "manual Retry") await failReadsUntilNextClick(page, "/api/task-occurrences");

      await allowReads();

      if (recovery === "manual Retry") await retry.tap();
      else await addHouseholdMember(request, emptyHousehold);

      const undo = page.getByRole("checkbox", {
        name: `Undo ${task.title} for Ada`,
        exact: true,
        includeHidden: true,
      });

      await expect(undo).toHaveAttribute("aria-checked", "true");
      await expect(menu).toHaveCount(0);
      await expect(page.getByRole("button", { name: task.title, exact: true })).toBeVisible();
      await expect(actions).toHaveAttribute("aria-expanded", "false");

      await actions.press("Enter");
      await expect(menu.getByRole("menuitem", { name: "Undo", exact: true })).toBeVisible();
      await expect(skip).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(actions).toBeFocused();
      expect(writes).toEqual([]);
    });
  }

  for (const editor of ["task", "view"]) {
    test(`keeps the ${editor} editor draft through a failed read and SSE recovery`, async ({
      page,
      request,
      emptyHousehold,
    }) => {
      if (editor === "task") {
        await page.getByRole("button", { name: task.title, exact: true }).tap();
      } else {
        await page.getByRole("button", { name: /^Board view:/ }).tap();
        await page.getByRole("menuitem", { name: "Edit view", exact: true }).tap();
      }

      const dialog = page.getByRole("dialog", { name: `Edit ${editor}` });

      const input = dialog.getByRole("textbox", {
        name: editor === "task" ? "Title" : "View name",
      });

      await input.fill("Unsaved draft");

      const allowReads = await failTaskOccurrenceReads(page, `${emptyHousehold}/api`);

      await addHouseholdMember(request, emptyHousehold);

      const notice = page
        .getByRole("status", { includeHidden: true })
        .filter({ hasText: "Last updated" });

      await expect(notice).toBeAttached();
      await expect(input).toHaveValue("Unsaved draft");

      await allowReads();
      await addHouseholdMember(request, emptyHousehold);
      await expect(
        page.getByRole("button", { name: task.title, exact: true, includeHidden: true }),
      ).toBeVisible();
      await expect(notice).toHaveCount(0);
      await expect(input).toHaveValue("Unsaved draft");
    });
  }
});

test("creates, edits and deletes tasks and saved views", async ({ page, request }) => {
  const suffix = randomUUID().slice(0, 8);
  const title = `Wash towels ${suffix}`;
  const updated = `Fold towels ${suffix}`;
  const name = `Chores ${suffix}`;
  const renamed = `Weekly chores ${suffix}`;

  const member = await addHouseholdMember(request);
  await page.goto("/tasks?view=by-person");
  await page.getByRole("button", { name: "Add task", exact: true }).tap();

  const task = page.getByRole("dialog", { name: "Add task" });
  await settledSheet(task);
  await task.getByRole("button", { name: "Save task" }).tap();
  await expect(task.getByRole("alert")).toHaveText("Enter a title.");
  await task.getByRole("textbox", { name: "Title" }).fill(title);
  await task.getByRole("radio", { name: "Laundry" }).tap();
  await task.getByRole("checkbox", { name: member.name }).tap();
  const repeat = task.getByRole("combobox", { name: "Repeat" });

  expect((await repeat.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await repeat.tap();
  await page.getByRole("option", { name: "Daily", exact: true }).tap();
  await task.getByRole("combobox", { name: "Time of day" }).tap();
  await page.getByRole("option", { name: "Parts of day", exact: true }).tap();
  await task.getByRole("checkbox", { name: "Evening" }).tap();
  await task.getByRole("button", { name: "Save task" }).tap();

  await page.getByRole("button", { name: title, exact: true }).tap();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  await settledSheet(edit);
  await expect(edit.getByRole("combobox", { name: "Repeat" })).toHaveText("Daily");
  await expect(edit.getByRole("checkbox", { name: "Evening" })).toBeChecked();
  await expect(edit.getByRole("checkbox", { name: member.name })).toBeChecked();
  await edit.getByRole("textbox", { name: "Title" }).fill(updated);
  await edit.getByRole("button", { name: "Save task" }).tap();
  await page.getByRole("button", { name: updated, exact: true }).tap();
  await settledSheet(edit);
  await edit.getByRole("button", { name: "Delete task" }).tap();
  const confirm = page.getByRole("alertdialog", { name: "Delete task?" });

  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Edit task", includeHidden: true })).toBeVisible();
  await page.keyboard.press("Escape");
  const deleteTask = edit.getByRole("button", { name: "Delete task" });

  await expect(deleteTask).toBeFocused();
  await deleteTask.tap();
  await confirm.getByRole("button", { name: "Confirm delete" }).tap();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("button", { name: updated, exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: /^Board view:/ }).tap();
  await page.getByRole("menuitem", { name: "Add view" }).tap();
  const add = page.getByRole("dialog", { name: "Add view" });
  await settledSheet(add);
  await add.getByRole("textbox", { name: "View name" }).fill(name);

  for (const [field, choice] of [
    ["Group by", "Due date"],
    ["Layout", "List"],
    ["Sort by", "Title"],
    ["Date range", "This week"],
  ] as const) {
    await add.getByRole("combobox", { name: field }).tap();
    await page.getByRole("option", { name: choice, exact: true }).tap();
  }

  await add.getByRole("checkbox", { name: "Only selected members" }).check();
  await add.getByRole("checkbox", { name: member.name }).press("Space");
  await add.getByRole("checkbox", { name: "Show completed tasks" }).uncheck();
  await add.getByRole("button", { name: "Save view" }).tap();

  await expect(
    page.getByRole("button", { name: `Board view: ${name}`, exact: true }),
  ).toBeVisible();
  const views = await (await request.get("/api/task-views")).json();
  const saved = views.find((entry: { name: string }) => entry.name === name);
  expect(saved).toMatchObject({
    groupBy: "due",
    layout: "list",
    sort: "title",
    range: "week",
    filter: { showCompleted: false, members: [member.id] },
  });
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === saved.id);

  await page.getByRole("button", { name: /^Board view:/ }).tap();
  await page.getByRole("menuitem", { name: "Edit view" }).tap();
  const settings = page.getByRole("dialog", { name: "Edit view" });
  await settledSheet(settings);
  await expect(settings.getByRole("combobox", { name: "Date range" })).toHaveText("This week");
  await expect(settings.getByRole("checkbox", { name: member.name })).toBeChecked();
  await settings.getByRole("textbox", { name: "View name" }).fill(renamed);
  await settings.getByRole("button", { name: "Save view" }).tap();
  await expect(
    page.getByRole("button", { name: `Board view: ${renamed}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Board view:/ }).tap();
  await page.getByRole("menuitem", { name: "Edit view" }).tap();
  await settledSheet(settings);
  await settings.getByRole("button", { name: "Delete view" }).tap();
  const deleteView = page.getByRole("alertdialog", { name: "Delete view?" });

  await expect(deleteView.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Edit view", includeHidden: true })).toBeVisible();
  await deleteView.getByRole("button", { name: "Confirm delete" }).tap();
  await expect(settings).toHaveCount(0);

  await expect(page.getByRole("button", { name: "Board view: By person" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "by-person");
});

test("saves the draft on retry after another device edits the task", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const tasksUrl = `${emptyHousehold}/api/tasks`;
  const id = randomUUID();
  const title = `Water plants ${id.slice(0, 8)}`;
  const updated = `Water seedlings ${id.slice(0, 8)}`;
  const draft = `My draft ${id.slice(0, 8)}`;

  const details = {
    title,
    assignees: [],
    completion: "any",
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
    schedule: { _tag: "Once" },
    partsOfDay: [],
    position: 0,
  };

  await addHouseholdMember(request, emptyHousehold);
  const created = await request.post(tasksUrl, { data: { id, ...details } });
  expect(created.ok()).toBe(true);
  const { version } = await created.json();

  await page.goto(`${emptyHousehold}/tasks?view=by-person`);
  await page.getByRole("button", { name: title, exact: true }).tap();
  const editor = page.getByRole("dialog", { name: "Edit task" });
  await settledSheet(editor);
  const input = editor.getByRole("textbox", { name: "Title" });
  await input.fill(draft);

  const remote = await request.put(`${tasksUrl}/${id}`, {
    data: { ...details, title: updated, version },
  });

  expect(remote.ok()).toBe(true);
  await expect(
    page.getByRole("button", { name: updated, exact: true, includeHidden: true }),
  ).toBeVisible();
  await editor.getByRole("button", { name: "Save task" }).tap();
  await expect(editor.getByRole("alert")).toHaveText(
    "This task changed on another device. Save again to replace it with your changes, or Cancel to keep theirs.",
  );
  await expect(input).toHaveValue(draft);
  await editor.getByRole("button", { name: "Save task" }).tap();
  await expect(editor).toHaveCount(0);

  await page.getByRole("button", { name: draft, exact: true }).tap();
  await settledSheet(editor);
  await expect(input).toHaveValue(draft);
  const saved = await request.get(tasksUrl);
  expect(saved.ok()).toBe(true);
  const current = (await saved.json()).find((entry: { id: string }) => entry.id === id);

  expect(current.title).toBe(draft);

  const removed = await request.delete(
    `${tasksUrl}/${id}?version=${encodeURIComponent(current.version)}`,
  );

  expect(removed.ok()).toBe(true);
  await expect(editor.getByRole("alert")).toHaveText("This task was deleted on another device.");
  await expect(editor.getByRole("button")).toHaveCount(2);
  await expect(editor.getByRole("button", { name: "Close", exact: true })).toHaveCount(2);
  await editor.getByRole("button", { name: "Close", exact: true }).last().tap();
  await expect(editor).toHaveCount(0);
});

async function expectMenuWithoutNativeChrome(menu: Locator) {
  const positioner = menu.locator("..");

  await expect(menu).toHaveCSS("outline-style", "none");
  await expect(positioner).toHaveCSS("outline-style", "none");
  await expect(positioner).toHaveCSS("border-top-width", "0px");
  await expect(positioner).toHaveCSS("padding-top", "0px");
  await expect(positioner).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
}

test("toggles settled ordering, keeps completion feedback and restores order on undo on a phone @phone", async ({
  page,
  request,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith("phone portrait"), "Exercises the 390×844 app layout");
  const id = randomUUID();
  const member = `Kit ${id.slice(0, 8)}`;
  const first = `A Wash ${id.slice(0, 8)}`;
  const second = `B Fold ${id.slice(0, 8)}`;
  const viewName = `Chores ${id.slice(0, 8)}`;

  expect(
    (
      await request.post("/api/members", {
        data: { id, name: member, colour: "#27634c" },
      })
    ).ok(),
  ).toBe(true);

  for (const [position, title] of [first, second].entries()) {
    expect(
      (
        await request.post("/api/tasks", {
          data: {
            id: `${id}-task-${position}`,
            title,
            assignees: [id],
            completion: "any",
            // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Public wire format.
            schedule: { _tag: "Once" },
            partsOfDay: [],
            position,
          },
        })
      ).ok(),
    ).toBe(true);
  }

  expect(
    (
      await request.post("/api/task-views", {
        data: {
          id,
          name: viewName,
          sort: "manual",
          groupBy: "member",
          range: "today",
          layout: "list",
          filter: {
            members: [id],
            partsOfDay: null,
            includeUnassigned: false,
            showCompleted: false,
            showSkipped: false,
          },
          position: 2,
        },
      })
    ).ok(),
  ).toBe(true);

  await page.goto(`/tasks?view=${id}`);
  await page.getByRole("button", { name: /^Board view:/ }).tap();
  const viewsMenu = page.getByRole("menu", { name: "Board view" });
  await expectMenuWithoutNativeChrome(viewsMenu);
  await viewsMenu.getByRole("menuitem", { name: "Edit view" }).tap();
  const settings = page.getByRole("dialog", { name: "Edit view" });
  await settledSheet(settings);
  await settings.getByRole("checkbox", { name: "Settle checked-off chores" }).check();
  await expect(settings.getByRole("checkbox", { name: "Show completed tasks" })).toBeChecked();
  await settings.getByRole("button", { name: "Save view" }).tap();
  await expect(settings).toHaveCount(0);

  const titles = page.getByRole("button", { name: new RegExp(`^(?:${first}|${second})$`) });
  await expect(titles).toHaveText([first, second]);
  const menuTrigger = page.getByRole("button", { name: `Actions for ${first} for ${member}` });
  await menuTrigger.tap();
  const menu = page.getByRole("menu");
  await expectMenuWithoutNativeChrome(menu);
  await menu.evaluate((node) => {
    const options = { preventScroll: true, focusVisible: true };
    node.focus(options);
  });
  await expect(menu).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Escape");
  await menuTrigger.press("ArrowDown");
  const skip = menu.getByRole("menuitem", { name: "Skip" });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Escape");

  await page.emulateMedia({ reducedMotion: "reduce" });
  const toggle = page.getByRole("checkbox", { name: `Mark ${first} done for ${member}` });
  const undo = page.getByRole("checkbox", { name: `Undo ${first} for ${member}` });
  await toggle.tap();
  await expect(undo).toHaveAttribute("aria-checked", "true");
  await expect(titles).toHaveText([second, first]);
  await settledBoard(page);
  await undo.tap();
  await expect(titles).toHaveText([first, second]);
});

test("runs today's ordered personal steps with safe completion and live undo", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const suffix = randomUUID();
  const ada = { id: `ada-${suffix}`, name: `Ada ${suffix.slice(0, 5)}`, colour: "#367951" };
  const max = { id: `max-${suffix}`, name: `Max ${suffix.slice(0, 5)}`, colour: "#6961bd" };

  for (const member of [ada, max]) {
    const response = await request.post(`${emptyHousehold}/api/members`, { data: member });

    expect(response.ok()).toBe(true);
  }

  const addTask = async (
    label: string,
    position: number,
    partOfDay: string,
    completion: "each" | "any" = "each",
  ) => {
    const id = `${position}-${partOfDay}-${suffix}`;
    const title = `${label} ${suffix.slice(0, 5)}`;

    const response = await request.post(`${emptyHousehold}/api/tasks`, {
      data: {
        id,
        title,
        position,
        assignees: [ada.id, max.id],
        completion,
        // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
        schedule: { _tag: "Once" },
        partsOfDay: [partOfDay],
      },
    });

    expect(response.ok()).toBe(true);

    return { id, title };
  };

  const first = await addTask("Get dressed", 20, "morning");
  const next = await addTask("Brush teeth", 40, "morning");

  await addTask("Pack school bag", 0, "afternoon");
  const shared = await addTask("Set the table", 0, "morning", "any");

  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";

  if (testInfo.project.name.includes("phone"))
    await page.setViewportSize({ width: 320, height: 640 });

  await page.goto(`${emptyHousehold}/tasks?view=by-time-of-day${density}`);

  const board = page.getByRole("tab", { name: "Board" });
  const routineTab = page.getByRole("tab", { name: "My routine", exact: true });
  await board.press("ArrowRight");
  await expect(routineTab).toBeFocused();
  await expect(board).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(routineTab).toHaveAttribute("aria-selected", "true");

  const routine = page.getByRole("tabpanel", { name: "My routine" });
  await expect(routine).toBeVisible();
  await expect(routine.getByRole("heading", { name: "Whose routine?" })).toBeVisible();
  await expect(routine.getByRole("progressbar")).toHaveCount(0);

  const personalRead = page.waitForResponse((response) => {
    const url = new URL(response.url());

    return (
      url.origin === emptyHousehold &&
      url.pathname === "/api/task-routine" &&
      url.searchParams.get("memberId") === ada.id
    );
  });

  await routine.getByRole("button", { name: ada.name, exact: true }).tap();
  expect((await personalRead).ok()).toBe(true);

  const mark = routine.getByRole("button", { name: `Mark done: ${first.title}` });
  const markNext = routine.getByRole("button", { name: `Mark done: ${next.title}` });
  await expect(mark).toBeEnabled();
  await expect(routine.getByText(next.title, { exact: true })).toBeVisible();
  await expect(routine.getByText(shared.title, { exact: true })).toHaveCount(0);
  await expect(routine.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "0 of 3 finished",
  );
  expect(await routine.evaluate((panel) => panel.scrollWidth)).toBeLessThanOrEqual(
    await routine.evaluate((panel) => panel.clientWidth),
  );

  const target = await mark.boundingBox();

  if (target === null) throw new Error("Expected a visible routine action");

  expect(target.height).toBeGreaterThanOrEqual(density ? 56 : 44);

  const letWriteFinish = Promise.withResolvers<void>();
  let writes = 0;
  const preconditions: Array<string | null> = [];

  await page.route(`${emptyHousehold}/api/task-completions?*`, async (route) => {
    preconditions.push(new URL(route.request().url()).searchParams.get("expectedPersonalSlot"));

    if (route.request().method() === "PUT") {
      writes++;
      await letWriteFinish.promise;
    }

    await route.continue();
  });

  try {
    await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
    await expect.poll(() => writes).toBe(1);
    await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
    await board.press("Enter");
    await expect(routine).toBeVisible();
    await expect(routine.getByRole("status").getByText("Opening Board once")).toBeAttached();
    await routineTab.press("Enter");
    await expect(routine.getByRole("status").getByText("Opening Board once")).toHaveCount(0);
  } finally {
    letWriteFinish.resolve();
  }

  await expect(markNext).toBeEnabled();
  await expect(routine.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "1 of 3 finished",
  );
  expect(writes).toBe(1);

  const undo = routine.getByRole("button", { name: `Undo ${first.title} (Morning)`, exact: true });
  await expect(undo).toBeEnabled();
  await undo.press("Enter");
  await expect(mark).toBeEnabled();
  expect(preconditions).toEqual([ada.id, ada.id]);

  const remoteWrite = await request.put(`${emptyHousehold}/api/task-completions?timeZone=UTC`, {
    data: {
      taskId: first.id,
      occurrenceKey: "once",
      partOfDay: "morning",
      memberId: ada.id,
      status: "done",
    },
  });

  expect(remoteWrite.ok()).toBe(true);
  await expect(markNext).toBeEnabled();

  await routine.getByRole("button", { name: "Change person" }).tap();
  await routine.getByRole("button", { name: max.name, exact: true }).tap();
  await expect(mark).toBeEnabled();
  await expect(routine.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "0 of 3 finished",
  );

  await board.press("Enter");
  await expect(board).toBeFocused();
  await expect(routine).toBeHidden();
  await expect(page.getByRole("button", { name: "Board view: By time of day" })).toBeVisible();
  await expect(page).toHaveURL(`${emptyHousehold}/tasks?view=by-time-of-day${density}`);
});

async function holdNextRoutineRequest(page: Page, url: string | RegExp) {
  const held = Promise.withResolvers<Request>();
  const release = Promise.withResolvers<void>();

  await page.route(
    url,
    async (route) => {
      held.resolve(route.request());
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );

  return { request: held.promise, release: () => release.resolve() };
}

test("requires a fresh routine action when the displayed revisions change", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const memberId = "ada";
  const taskId = "brush-teeth";
  const title = "Brush teeth";
  const memberUrl = `${origin}/api/members/${memberId}`;
  const recognitionUrl = `${origin}/api/task-recognition?taskId=${taskId}&memberId=${memberId}`;
  const target = { taskId, occurrenceKey: "once", partOfDay: "morning", memberId };
  const readRoutine = Schema.decodeUnknownSync(VersionedTaskRoutine);
  const readMember = Schema.decodeUnknownSync(Member);
  const readGuard = Schema.decodeUnknownSync(Schema.fromJsonString(TaskCompletionGuard));

  const memberResponse = await request.post(`${origin}/api/members`, {
    data: { id: memberId, name: "Ada", colour: "#367951" },
  });

  await expect(memberResponse).toBeOK();
  const member = readMember(await memberResponse.json());

  await expect(
    await request.post(`${origin}/api/tasks`, {
      data: {
        id: taskId,
        title,
        assignees: [memberId],
        completion: "each",
        schedule: OnceSchedule.make({}),
        partsOfDay: [target.partOfDay],
        position: 0,
      },
    }),
  ).toBeOK();

  await page.goto(`${origin}/tasks?view=by-time-of-day`);
  await page.getByRole("tab", { name: "My routine", exact: true }).tap();
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  const heading = routine.getByRole("heading", { name: "Today’s routine", exact: true });

  const today = page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Today", exact: true });

  const mark = routine.getByRole("button", { name: `Mark done: ${title}` });
  const undo = routine.getByRole("button", { name: `Undo ${title} (Morning)`, exact: true });
  const changed = routine.getByRole("alert").filter({ hasText: "Your steps changed." });
  const firstRead = page.waitForResponse(`${origin}/api/task-routine?*`);
  await routine.getByRole("button", { name: "Ada", exact: true }).tap();
  const displayed = await firstRead;
  const routineUrl = displayed.url();
  const initial = readRoutine(await displayed.json());
  expect(initial.current?.slot.at).toBeNull();
  await expect(mark).toBeEnabled();

  const writePattern = `${origin}/api/task-completions?*`;
  const writeUrl = `${origin}/api/task-completions?${new URLSearchParams({ timeZone: initial.timeZone })}`;
  const undoUrl = `${writeUrl}&${new URLSearchParams(target)}`;
  const writes: Request[] = [];

  page.on("request", (sent) => {
    if (sent.url().startsWith(`${origin}/api/task-completions?`)) writes.push(sent);
  });

  const beforePreflight = await holdNextRoutineRequest(page, routineUrl);

  const preflightRead = beforePreflight.request.then((sent) =>
    page.waitForResponse((response) => response.request() === sent),
  );

  try {
    await mark.tap();
    await beforePreflight.request;
    await today.press("Enter");
    await expect(page).toHaveURL(`${origin}/tasks?view=by-time-of-day`);
    await expect(routine.getByText("Saving your step…")).toBeVisible();
    await expect(await request.put(writeUrl, { data: { ...target, status: "done" } })).toBeOK();
    expect((await request.delete(undoUrl)).status()).toBe(204);
  } finally {
    beforePreflight.release();
  }

  await expect(changed).toBeVisible();
  await expect(mark).toBeEnabled();
  await expect(today).toBeFocused();
  expect(writes).toHaveLength(0);
  const restored = readRoutine(await (await preflightRead).json()).current;
  expect(restored?.occurrence.id).toBe(initial.current?.occurrence.id);
  expect(restored?.slot.at).toBeNull();
  expect(restored?.slot.slotVersion).not.toBe(initial.current?.slot.slotVersion);
  expect(await (await request.get(recognitionUrl)).json()).toEqual([]);

  const beforeRetry = await holdNextRoutineRequest(page, routineUrl);

  try {
    await mark.press("Enter");
    await beforeRetry.request;
    await today.press("Enter");
    await expect(page).toHaveURL(`${origin}/tasks?view=by-time-of-day`);
    await mark.focus();
  } finally {
    beforeRetry.release();
  }

  await expect(undo).toBeEnabled();
  await expect(heading).toBeFocused();
  const completed = readRoutine(await (await request.get(routineUrl)).json()).steps[0];
  expect(completed?.slot.status).toBe("done");
  expect(writes).toHaveLength(1);

  const beforeUndo = await holdNextRoutineRequest(page, writePattern);

  const undoConflict = page.waitForResponse(
    (response) => response.request().method() === "DELETE" && response.status() === 409,
  );

  try {
    await undo.tap();
    const sent = await beforeUndo.request;
    const query = new URL(sent.url()).searchParams;
    expect(sent.method()).toBe("DELETE");
    await today.press("Enter");
    await expect(page).toHaveURL(`${origin}/tasks?view=by-time-of-day`);
    expect(query.get("expectedPersonalSlot")).toBe(memberId);
    expect(readGuard(query.get("guard"))).toMatchObject({
      taskVersion: completed?.occurrence.taskVersion,
      slotVersion: completed?.slot.slotVersion,
      actorVersion: member.version,
    });

    expect((await request.delete(undoUrl)).status()).toBe(204);
    await expect(await request.put(writeUrl, { data: { ...target, status: "done" } })).toBeOK();
  } finally {
    beforeUndo.release();
  }

  await undoConflict;
  await expect(changed).toBeVisible();
  await expect(undo).toBeEnabled();
  expect(await (await request.get(recognitionUrl)).json()).toHaveLength(1);

  await undo.press("Enter");
  await expect(mark).toBeEnabled();
  await expect(heading).toBeFocused();
  const pending = readRoutine(await (await request.get(routineUrl)).json()).current;
  expect(pending?.slot.at).toBeNull();

  const beforeDone = await holdNextRoutineRequest(page, writePattern);

  const doneConflict = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.status() === 409,
  );

  try {
    await mark.tap();
    const sent = await beforeDone.request;
    const query = new URL(sent.url()).searchParams;
    expect(sent.method()).toBe("PUT");
    await today.press("Enter");
    await expect(page).toHaveURL(`${origin}/tasks?view=by-time-of-day`);
    expect(query.get("expectedPersonalSlot")).toBe(memberId);
    expect(readGuard(query.get("guard"))).toMatchObject({
      taskVersion: pending?.occurrence.taskVersion,
      slotVersion: pending?.slot.slotVersion,
      actorVersion: member.version,
    });

    await expect(
      await request.put(memberUrl, {
        data: { name: "Ada Updated", colour: member.colour, version: member.version },
      }),
    ).toBeOK();
  } finally {
    beforeDone.release();
  }

  await doneConflict;
  await expect(changed).toBeVisible();
  await expect(mark).toBeEnabled();
  expect(await (await request.get(recognitionUrl)).json()).toEqual([]);

  await page.route(
    writePattern,
    async (route) => {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    },
    { times: 1 },
  );
  await mark.tap();
  await expect(routine.getByRole("alert")).toHaveText(/Couldn’t confirm that change/);
  await expect(undo).toBeEnabled();
  expect(await (await request.get(recognitionUrl)).json()).toHaveLength(1);
  expect(writes.map((sent) => sent.method())).toEqual(["PUT", "DELETE", "DELETE", "PUT", "PUT"]);
  expect(
    new Set(
      writes.map((sent) => readGuard(new URL(sent.url()).searchParams.get("guard")).operationId),
    ).size,
  ).toBe(writes.length);
  await today.press("Enter");
  await expect(page).toHaveURL(`${origin}/today?view=by-time-of-day`);
});

for (const change of ["roster reflow", "action change", "task removal", "cancellation"] as const) {
  test(`handles a native touch on Skip across ${change}`, async ({
    page,
    request,
    emptyHousehold,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== "chromium" || !testInfo.project.name.endsWith("tablet portrait"),
      "Uses Chromium CDP to hold a native touch across a tablet layout change",
    );

    const title = "Brush teeth";
    const memberId = "z-ada";
    const otherId = "housemate-0";

    const createMember = async (id: string, name: string) => {
      const response = await request.post(`${emptyHousehold}/api/members`, {
        data: { id, name, colour: "#27634c" },
      });

      expect(response.ok()).toBe(true);
    };

    await Promise.all([
      createMember(memberId, "Ada"),
      ...Array.from({ length: 5 }, (_, index) =>
        createMember(`housemate-${index}`, `Housemate ${index}`),
      ),
    ]);

    const taskId = "brush-teeth";

    const created = await request.post(`${emptyHousehold}/api/tasks`, {
      data: {
        id: taskId,
        title,
        assignees: [memberId, otherId],
        completion: "each",
        // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Public wire format.
        schedule: { _tag: "Once" },
        partsOfDay: ["morning"],
        position: 0,
      },
    });

    expect(created.ok()).toBe(true);
    const { version } = await created.json();

    const [occurrences] = await Promise.all([
      page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/task-occurrences",
      ),
      page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/changes" && response.ok(),
      ),
      page.goto(`${emptyHousehold}/tasks?view=by-person`),
    ]);

    const actions = page.getByRole("button", { name: `Actions for ${title} for Ada`, exact: true });
    const menu = page.getByRole("menu");
    const skip = menu.getByRole("menuitem", { name: "Skip", exact: true });
    await actions.tap();
    await skip.tap({ trial: true });

    const box = await skip.boundingBox();

    if (box === null) throw new Error("Expected a visible Skip action");

    const point = { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2) };
    expect(
      await skip.evaluate(
        (item, { x, y }) => item.contains(document.elementFromPoint(x, y)),
        point,
      ),
    ).toBe(true);

    const writes: Array<{ method: string; payload: unknown }> = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      const method = request.method();

      if (method !== "GET" && (path === "/api/task-completions" || path === "/api/task-order")) {
        writes.push({ method, payload: request.postDataJSON() });
      }
    });

    const target = { taskId, occurrenceKey: "once", partOfDay: "morning", memberId };
    const input = await page.context().newCDPSession(page);
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });

    if (change === "roster reflow") {
      await input.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ ...point, x: point.x - 12 }],
      });
      await createMember("000-new", "New housemate");
      await expect(menu.getByRole("menuitem", { name: "Move to New housemate" })).toBeVisible();
      await expect.poll(async () => (await skip.boundingBox())?.x).toBeGreaterThan(point.x);
    } else if (change === "action change") {
      const completed = await request.put(`${emptyHousehold}/api/task-completions?timeZone=UTC`, {
        data: { ...target, status: "done" },
      });

      expect(completed.ok()).toBe(true);
      await expect(menu.getByRole("menuitem", { name: "Undo", exact: true })).toBeVisible();
      await expect(skip).toHaveCount(0);
    } else if (change === "task removal") {
      const removed = await request.delete(
        `${emptyHousehold}/api/tasks/${taskId}?version=${encodeURIComponent(version)}`,
      );

      expect(removed.ok()).toBe(true);
      await expect(actions).toHaveCount(0);
    }

    const saved =
      change === "roster reflow"
        ? page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === "/api/task-completions" &&
              response.request().method() === "PUT",
          )
        : null;

    await input.send("Input.dispatchTouchEvent", {
      type: change === "cancellation" ? "touchCancel" : "touchEnd",
      touchPoints: [],
    });
    await input.detach();

    if (saved !== null) {
      expect((await saved).ok()).toBe(true);
      await expect(
        page.getByRole("heading", { name: "New housemate", exact: true }),
      ).toBeAttached();
      await expect(
        page.getByRole("checkbox", { name: `Mark ${title} done for Ada` }),
      ).toBeDisabled();
      await expect(page.getByRole("menu")).toHaveCount(0);
    }

    const persisted = await request.get(occurrences.url());
    expect(persisted.ok()).toBe(true);

    const tasks: Array<{
      taskId: string;
      slots: Array<{ memberId: string; status: string }>;
    }> = await persisted.json();

    const occurrence = tasks.find((item) => item.taskId === taskId);

    if (change === "task removal") {
      expect(occurrence).toBeUndefined();
    } else {
      expect(occurrence?.slots).toHaveLength(2);
      const statuses = new Map(occurrence?.slots.map(({ memberId, status }) => [memberId, status]));

      expect(["pending", "late"]).toContain(statuses.get(otherId));

      if (change === "cancellation") {
        expect(["pending", "late"]).toContain(statuses.get(memberId));
      } else {
        expect(statuses.get(memberId)).toBe(change === "roster reflow" ? "skipped" : "done");
      }
    }

    expect(writes).toEqual(
      change === "roster reflow"
        ? [{ method: "PUT", payload: { ...target, status: "skipped" } }]
        : [],
    );

    if (change === "cancellation") {
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await actions.press("ArrowDown");
      await expect(skip).toBeFocused();
      await skip.press("Enter");
      await expect(
        page.getByRole("checkbox", { name: `Mark ${title} done for Ada` }),
      ).toBeDisabled();
      await expect(menu).toHaveCount(0);
    }
  });
}

const decodeOccurrences = Schema.decodeUnknownSync(Schema.Array(VersionedTaskOccurrence));

const decodeGuard = Schema.decodeUnknownSync(Schema.fromJsonString(TaskCompletionGuard));

async function sharedChore(
  page: Page,
  request: APIRequestContext,
  origin: string,
  done: boolean,
  path = "tasks?view=by-person",
) {
  const api = `${origin}/api`;
  const title = "Refill water bottle";

  const members = await Promise.all(
    ["Ada", "Sam"].map(async (name) => {
      const id = name.toLowerCase();

      const response = await request.post(`${api}/members`, {
        data: { id, name, colour: "#27634c" },
      });

      expect(response.status()).toBe(201);

      return Schema.decodeUnknownSync(Member)(await response.json());
    }),
  );

  const taskId = "water-bottle";

  const created = await request.post(`${api}/tasks`, {
    data: {
      id: taskId,
      title,
      assignees: ["ada", "sam"],
      completion: "any",
      // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Public wire format.
      schedule: { _tag: "Once" },
      partsOfDay: [],
      position: 0,
    },
  });

  expect(created.status()).toBe(201);

  const completions = `${api}/task-completions`;
  const params = { timeZone: "UTC", taskId, occurrenceKey: "once", memberId: "ada" };

  const markDone = async (memberId: string) => {
    const response = await request.put(completions, {
      params: { timeZone: params.timeZone },
      data: {
        taskId,
        occurrenceKey: params.occurrenceKey,
        partOfDay: null,
        memberId,
        status: "done",
      },
    });

    expect(response.status()).toBe(200);
  };

  const undoDone = async () => {
    const response = await request.delete(completions, { params });
    expect(response.status()).toBe(204);
  };

  if (done) await markDone("ada");

  const occurrenceUrl = `${api}/task-occurrences?*`;

  const [read] = await Promise.all([
    page.waitForRequest((request) => request.url().startsWith(`${api}/task-occurrences?`)),
    page.waitForResponse((response) => response.url() === `${api}/changes` && response.ok()),
    page.goto(`${origin}/${path}`),
  ]);

  const persisted = async (url = read.url()) => {
    const response = await request.get(url);
    await expect(response).toBeOK();

    const occurrence = decodeOccurrences(await response.json()).find(
      (item) => item.taskId === taskId,
    );

    const slot = occurrence?.slots[0];

    if (occurrence === undefined || slot === undefined)
      throw new Error("Expected the shared chore slot");

    expect(occurrence.slots).toHaveLength(1);
    expect(slot.memberId).toBeNull();

    return { taskVersion: occurrence.taskVersion, ...slot };
  };

  return {
    title,
    members,
    occurrenceUrl,
    completions,
    initial: await persisted(),
    persisted,
    markDone,
    undoDone,
  };
}

async function holdOccurrenceReads(page: Page, url: string) {
  const held = Promise.withResolvers<string>();
  const gate = Promise.withResolvers<void>();

  await page.route(url, async (route) => {
    held.resolve(route.request().url());
    await gate.promise;
    await route.continue();
  });

  return {
    started: held.promise,
    release: () => gate.resolve(),
    restore: async () => {
      gate.resolve();
      await page.unrouteAll({ behavior: "wait" });
    },
  };
}

for (const scenario of [
  "stale Skip",
  "stale Undo after Sam finishes",
  "stale Undo after Ada finishes again",
] as const) {
  test(`rejects ${scenario} while the board occurrence read is held`, async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const undo = scenario !== "stale Skip";
    const actor = scenario === "stale Undo after Ada finishes again" ? "ada" : "sam";
    const chore = await sharedChore(page, request, emptyHousehold, undo);

    const trigger = page.getByRole("button", {
      name: `Actions for ${chore.title} for Ada`,
      exact: true,
    });

    const item = page.getByRole("menuitem", { name: undo ? "Undo" : "Skip", exact: true });
    await trigger.tap();
    await expect(item).toBeVisible();

    const reads = await holdOccurrenceReads(page, chore.occurrenceUrl);

    try {
      if (undo) await chore.undoDone();
      await chore.markDone(actor);
      const url = await reads.started;
      const intervening = await chore.persisted(url);
      expect(intervening).toMatchObject({ status: "done", completedBy: actor });
      expect(intervening.slotVersion).not.toBe(chore.initial.slotVersion);

      const [rejected] = await Promise.all([
        page.waitForResponse((response) => response.url().startsWith(`${chore.completions}?`), {
          timeout: 5_000,
        }),
        item.tap(),
      ]);

      expect(rejected.status()).toBe(409);
      const guard = decodeGuard(new URL(rejected.url()).searchParams.get("guard"));
      expect(guard).toMatchObject({
        taskVersion: chore.initial.taskVersion,
        slotVersion: chore.initial.slotVersion,
        actorVersion: chore.members.find(({ id }) => id === "ada")?.version,
      });
      await expect(page.getByRole("alert")).toContainText("Check its status");
      expect(await chore.persisted(url)).toEqual(intervening);

      reads.release();
      await expect(
        page.getByText(`Done by ${actor === "ada" ? "Ada" : "Sam"}`, { exact: true }).first(),
      ).toBeVisible();
      await trigger.press("Enter");

      const freshUndo = page.getByRole("menuitem", { name: "Undo", exact: true });

      await expect
        .poll(() => freshUndo.getAttribute("data-task-menu-touch"))
        .toContain(intervening.slotVersion);

      const [saved] = await Promise.all([
        page.waitForResponse((response) => response.url().startsWith(`${chore.completions}?`)),
        freshUndo.press("Enter"),
      ]);

      expect(saved.status()).toBe(204);
      expect(decodeGuard(new URL(saved.url()).searchParams.get("guard")).operationId).not.toBe(
        guard.operationId,
      );
      expect((await chore.persisted()).completedBy).toBeNull();
    } finally {
      await reads.restore();
    }
  });
}

for (const actor of ["sam", "ada"] as const) {
  test(`cancels a native touch on Undo when ${actor} replaces its completion`, async ({
    page,
    request,
    emptyHousehold,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== "chromium" || !testInfo.project.name.endsWith("tablet portrait"),
      "Uses Chromium CDP to hold a native touch while SSE refreshes the menu",
    );

    const chore = await sharedChore(page, request, emptyHousehold, true);

    const trigger = page.getByRole("button", {
      name: `Actions for ${chore.title} for Ada`,
      exact: true,
    });

    const menu = page.getByRole("menu");
    const undo = menu.getByRole("menuitem", { name: "Undo", exact: true });
    await trigger.tap();
    await undo.tap({ trial: true });
    const box = await undo.boundingBox();
    const original = await undo.getAttribute("data-task-menu-touch");

    if (box === null || original === null) throw new Error("Expected a touch-enabled Undo action");

    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(`${chore.completions}?`)) writes.push(request.method());
    });
    const reads = await holdOccurrenceReads(page, chore.occurrenceUrl);

    const input = await page.context().newCDPSession(page);

    try {
      await input.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await chore.undoDone();
      await reads.started;
      await chore.markDone(actor);
      reads.release();
      await expect(undo).not.toHaveAttribute("data-task-menu-touch", original);
      await expect(undo).toBeVisible();
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      expect(await chore.persisted()).toMatchObject({ status: "done", completedBy: actor });
      expect(writes).toEqual([]);
    } finally {
      await reads.restore();
      await input.detach();
    }
  });
}

test("rejects a stale anonymous Today Undo while the chore occurrence read is held", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const chore = await sharedChore(page, request, emptyHousehold, true, "today");
  const checkbox = page.getByRole("checkbox", { name: `${chore.title}, Ada, Sam`, exact: true });
  await expect(checkbox).toBeChecked();

  const reads = await holdOccurrenceReads(page, chore.occurrenceUrl);

  try {
    await chore.undoDone();
    await chore.markDone("sam");
    const url = await reads.started;
    const intervening = await chore.persisted(url);

    const [rejected] = await Promise.all([
      page.waitForResponse((response) => response.url().startsWith(`${chore.completions}?`), {
        timeout: 5_000,
      }),
      checkbox.tap(),
    ]);

    expect(rejected.status()).toBe(409);
    const query = new URL(rejected.url()).searchParams;
    expect(query.get("memberId")).toBeNull();
    expect(decodeGuard(query.get("guard"))).toMatchObject({
      taskVersion: chore.initial.taskVersion,
      slotVersion: chore.initial.slotVersion,
      actorVersion: null,
    });
    await expect(page.getByRole("alert").filter({ hasText: "Check its status" })).toBeVisible();
    expect(await chore.persisted(url)).toEqual(intervening);
  } finally {
    await reads.restore();
  }
});

test("refreshes Today after a lost completion reply without replaying the write", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const chore = await sharedChore(page, request, emptyHousehold, false, "today");
  const checkbox = page.getByRole("checkbox", { name: `${chore.title}, Ada, Sam`, exact: true });
  const writes: TaskCompletionGuard[] = [];

  await expect(checkbox).toBeEnabled();
  await page.route(`${chore.completions}?*`, async (route) => {
    const guard = decodeGuard(new URL(route.request().url()).searchParams.get("guard"));

    writes.push(guard);

    const response = await route.fetch();

    expect(response.status()).toBe(200);

    await chore.markDone("sam");
    await route.abort("failed");
  });

  await checkbox.press("Space");
  await expect(page.getByRole("alert")).toContainText("Couldn’t confirm the chore change");
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toBeEnabled();
  expect(await chore.persisted()).toMatchObject({ status: "done", completedBy: "sam" });
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    taskVersion: chore.initial.taskVersion,
    slotVersion: chore.initial.slotVersion,
    actorVersion: null,
  });
});

async function holdCompletionTouch(page: Page, button: Locator, update: () => Promise<void>) {
  await button.tap({ trial: true });
  const box = await button.boundingBox();

  if (box === null) throw new Error("Expected a visible chore control");

  const input = await page.context().newCDPSession(page);

  try {
    await input.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await update();
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await input.detach();
  }
}

for (const surface of ["Today", "Tasks"] as const) {
  test(`keeps Sam’s credit when a held ${surface} toggle becomes Undo`, async ({
    page,
    request,
    emptyHousehold,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== "chromium" || !testInfo.project.name.endsWith("tablet portrait"),
      "Uses Chromium CDP to hold a touch through a live completion",
    );

    const today = surface === "Today";

    const chore = await sharedChore(
      page,
      request,
      emptyHousehold,
      false,
      today ? "today" : "tasks?view=by-person",
    );

    const checkbox = page.getByRole("checkbox", { name: `${chore.title}, Ada, Sam`, exact: true });

    const done = today
      ? checkbox
      : page.getByRole("checkbox", { name: `Mark ${chore.title} done for Ada`, exact: true });

    const undo = today
      ? checkbox
      : page.getByRole("checkbox", { name: `Undo ${chore.title} for Ada`, exact: true });

    const writes: string[] = [];

    page.on("request", (sent) => {
      if (sent.url().startsWith(`${chore.completions}?`)) writes.push(sent.method());
    });

    await holdCompletionTouch(page, done, async () => {
      await chore.markDone("sam");
      await expect(undo).toHaveAttribute("aria-checked", "true");
    });

    expect(await chore.persisted()).toMatchObject({ status: "done", completedBy: "sam" });
    expect(writes).toEqual([]);

    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.url().startsWith(`${chore.completions}?`)),
      undo.tap(),
    ]);

    expect(saved.status()).toBe(204);
    await expect(done).toHaveAttribute("aria-checked", "false");
    expect(await chore.persisted()).toMatchObject({ status: "pending", completedBy: null });
    expect(writes).toEqual(["DELETE"]);
  });
}

test("does not complete the next routine step under a held Mark done", async ({
  page,
  request,
  emptyHousehold,
  browserName,
}, testInfo) => {
  test.skip(
    browserName !== "chromium" || !testInfo.project.name.endsWith("tablet portrait"),
    "Uses Chromium CDP to hold a touch through a routine update",
  );

  const api = `${emptyHousehold}/api`;
  const member = { id: "ada", name: "Ada", colour: "#27634c" };
  await expect(await request.post(`${api}/members`, { data: member })).toBeOK();

  for (const [position, title] of ["Get dressed", "Brush teeth"].entries()) {
    const created = await request.post(`${api}/tasks`, {
      data: {
        id: `step-${position}`,
        title,
        position,
        assignees: [member.id],
        completion: "each",
        schedule: OnceSchedule.make({}),
        partsOfDay: ["morning"],
      },
    });

    expect(created.status()).toBe(201);
  }

  const stream = page.waitForResponse(
    (response) => response.url() === `${api}/changes` && response.ok(),
  );

  await page.goto(`${emptyHousehold}/tasks`);
  await stream;
  await page.getByRole("tab", { name: "My routine" }).tap();
  const routine = page.getByRole("tabpanel", { name: "My routine" });

  const personal = page.waitForResponse(
    (response) => response.url().startsWith(`${api}/task-routine?`) && response.ok(),
  );

  await routine.getByRole("button", { name: "Ada", exact: true }).tap();
  const url = (await personal).url();
  const first = routine.getByRole("button", { name: "Mark done: Get dressed" });
  const next = routine.getByRole("button", { name: "Mark done: Brush teeth" });
  const writes: string[] = [];
  page.on("request", (sent) => {
    if (sent.url().startsWith(`${api}/task-completions?`)) writes.push(sent.method());
  });

  await holdCompletionTouch(page, first, async () => {
    const response = await request.put(`${api}/task-completions?timeZone=UTC`, {
      data: {
        taskId: "step-0",
        occurrenceKey: "once",
        memberId: member.id,
        partOfDay: "morning",
        status: "done",
      },
    });

    expect(response.status()).toBe(200);
    await expect(next).toBeEnabled();
  });

  const read = Schema.decodeUnknownSync(VersionedTaskRoutine);
  expect(read(await (await request.get(url)).json()).current?.occurrence.taskId).toBe("step-1");
  expect(writes).toEqual([]);
  await next.tap();
  await expect(routine.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "2 of 2 finished",
  );
  expect(writes).toEqual(["PUT"]);
});

test("keeps streaks in step with a routine and peer Undo at narrow widths @pg", async ({
  page,
  request,
  emptyHousehold: origin,
}, testInfo) => {
  const wall = testInfo.project.name.includes("wall");

  if (testInfo.project.name.includes("phone"))
    await page.setViewportSize({ width: 320, height: 640 });

  const member = { id: "ada", name: "Ada Rivera-Hernández", colour: "#367951" };
  await expect(await request.post(origin + "/api/members", { data: member })).toBeOK();

  const task = {
    id: "herbs",
    title: "Water herbs",
    position: 0,
    assignees: [member.id],
    completion: "each",
    schedule: OnceSchedule.make({}),
    partsOfDay: [],
  };

  await expect(await request.post(origin + "/api/tasks", { data: task })).toBeOK();
  await page.goto(origin + "/tasks" + (wall ? "?density=wall" : ""));
  const streaksTab = page.getByRole("tab", { name: "Streaks" });
  const household = page.getByRole("region", { name: "Household chore streaks" });
  await streaksTab.press("Enter");
  await expect(household).toContainText(member.name);
  await expect(household.getByText("Not yet", { exact: true })).toBeVisible();
  await expect(streaksTab).toHaveAttribute("aria-selected", "true");
  const box = await streaksTab.boundingBox();

  if (!box) throw new Error("Missing household streaks control");
  expect(box.height).toBeGreaterThanOrEqual(wall ? 56 : 44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );

  const trigger = page.getByRole("tab", { name: "My routine" });
  await trigger.tap();
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  await routine.getByRole("button", { name: member.name, exact: true }).tap();
  const personal = routine.getByRole("region", { name: "Chore streak" });
  await expect(personal.getByText("Not yet", { exact: true })).toBeVisible();

  const expectAboveStreak = async (button: Locator) => {
    const action = await button.boundingBox();
    const panel = await personal.boundingBox();

    if (!action || !panel) throw new Error("Missing routine action or streak panel");
    expect(action.y + action.height).toBeLessThanOrEqual(panel.y);
  };

  const done = routine.getByRole("button", { name: "Mark done: Water herbs" });
  await expectAboveStreak(done);
  await done.tap();
  await expect(personal.getByText("Qualified")).toBeVisible();
  await expect(personal.getByText("1 day", { exact: true })).toHaveCount(2);
  await expect(routine.getByRole("button", { name: "Change person" })).toBeEnabled();
  await expectAboveStreak(routine.getByRole("button", { name: /Undo Water herbs/ }));
  await streaksTab.press("Enter");
  await expect(streaksTab).toBeFocused();
  await expect(household.getByText("Qualified")).toBeVisible();
  const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await expect(
    await request.delete(origin + "/api/task-completions", {
      params: { taskId: task.id, occurrenceKey: "once", memberId: member.id, timeZone },
    }),
  ).toBeOK();
  await expect(household.getByText("Not yet", { exact: true })).toBeVisible();
  await expect(household.getByText("0 days", { exact: true })).toHaveCount(2);
  await expect(streaksTab).toBeFocused();
  await page.getByRole("tab", { name: "Board" }).tap();
  await expect(household).toBeHidden();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "24px";
  });
  expect(await streaksTab.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(
    true,
  );
  await page.route("**/api/task-streaks?*", (route) => route.abort());
  await streaksTab.press("Enter");
  const retry = household.getByRole("button", { name: "Retry streaks" });
  await expect(retry).toBeVisible();
  await failReadsUntilNextClick(page, "/api/task-streaks");
  await page.unroute("**/api/task-streaks?*");
  await retry.press("Enter");
  await expect(household.getByRole("heading", { name: "Household chore streaks" })).toBeFocused();
  await failReadsUntilNextClick(page, "/api/members");
  await expect(
    await request.post(origin + "/api/members", { data: { ...member, id: "ben", name: "Ben" } }),
  ).toBeOK();
  const panel = page.getByRole("group", { name: "Household streaks" });
  await expect(panel.getByText(member.name)).toBeVisible();
  await page.getByRole("button", { name: "Retry", exact: true }).press("Enter");
  await expect(household).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await expect(household.getByText("Not yet", { exact: true })).toHaveCount(2);
});

test.describe("timed routine steps", () => {
  test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });
  test("shows the board clock in the current, next and finished steps @phone", async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(
      new Date(),
    );

    await expect(
      await request.post(origin + "/api/members", {
        data: { id: "ada", name: "Ada", colour: "#27634c" },
      }),
    ).toBeOK();

    for (const [position, { title, part, clock }] of [
      { title: "Fill the bowl", part: "morning", clock: "13:45" },
      { title: "Walk the dog", part: null, clock: "20:30" },
      { title: "Put away toys", part: null, clock: null },
    ].entries()) {
      const due =
        clock === null
          ? undefined
          : ZonedValue.make({ value: `${date}T${clock}:00`, timeZone: "America/New_York" });

      await expect(
        await request.post(origin + "/api/tasks", {
          data: {
            id: "routine-" + position,
            title,
            position,
            completion: "each",
            assignees: ["ada"],
            partsOfDay: part ? [part] : [],
            schedule: OnceSchedule.make(due ? { due } : {}),
          },
        }),
      ).toBeOK();
    }

    await page.goto(origin + "/tasks");
    await expect(page.getByText("5:30 PM", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add task", exact: true })).toBeEnabled();
    const membersUrl = /\/api\/members(?:\?|$)/u;
    const refresh = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const completions: Request[] = [];
    page.on("request", (sent) => {
      if (sent.method() === "PUT" && sent.url().startsWith(origin + "/api/task-completions?"))
        completions.push(sent);
    });
    await page.route(membersUrl, async (route) => {
      refresh.resolve();
      await release.promise;
      await route.continue();
    });
    const mark = page.getByRole("button", { name: "Mark done: Fill the bowl" });

    try {
      await page.getByRole("tab", { name: "My routine" }).click();
      await refresh.promise;
      await page.getByRole("button", { name: "Ada", exact: true }).press("Enter");
      await expect(page.getByText("Do now · Morning · 10:45 AM")).toBeVisible();
      await expect(page.getByText("Up next · 5:30 PM")).toBeVisible();
      await expect(mark).toBeDisabled();
      await mark.press("Enter");
      expect(completions).toHaveLength(0);
    } finally {
      release.resolve();
    }

    await expect(mark).toBeEnabled();
    expect(completions).toHaveLength(0);
    await mark.press("Enter");
    await expect(page.getByText("Morning · 10:45 AM · Done")).toBeVisible();
    await expect(page.getByText("Do now · 5:30 PM")).toBeVisible();
    await expect(page.getByText("Up next · Anytime")).toBeVisible();
    const undo = page.getByRole("button", { name: "Undo Fill the bowl (Morning · 10:45 AM)" });
    await expect(undo).toBeEnabled();
    expect(completions).toHaveLength(1);
    await undo.press("Enter");
    await expect(page.getByText("Do now · Morning · 10:45 AM")).toBeVisible();
  });
});

test("returns focus near the edited task and leaves it where the person moved on @landscape", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const api = `${emptyHousehold}/api`;
  await addHouseholdMember(request, emptyHousehold);

  for (const [position, title] of ["Feed cat", "Water plants"].entries()) {
    const response = await request.post(`${api}/tasks`, {
      data: {
        id: randomUUID(),
        title,
        assignees: [],
        completion: "any",
        // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
        schedule: { _tag: "Once" },
        partsOfDay: [],
        position,
      },
    });

    expect(response.ok()).toBe(true);
  }

  await page.goto(`${emptyHousehold}/tasks?view=by-person`);
  const first = page.getByRole("button", { name: "Feed cat", exact: true });
  const second = page.getByRole("button", { name: "Water plants", exact: true });
  const editor = page.getByRole("dialog", { name: "Edit task" });
  const board = page.getByRole("tab", { name: "Board" });

  await first.press("Enter");
  await expect(editor.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      window.setTimeout(() => frame(callback), 240);

      return 0;
    };
  });
  await editor.getByRole("button", { name: "Cancel" }).press("Enter");
  await board.focus();
  await expect(editor).toHaveCount(0);
  await drawn(page);
  await expect(board).toBeFocused();

  await page.reload();

  for (const [task, next] of [
    [first, second],
    [second, page.getByRole("button", { name: "Add task", exact: true })],
  ] as const) {
    await task.press("Enter");
    await editor.getByRole("button", { name: "Delete task" }).press("Enter");
    await page.getByRole("button", { name: "Confirm delete" }).press("Enter");
    await expect(editor).toHaveCount(0);
    await expect(next).toBeFocused();
  }
});

/** What the top of the task board shows in one frame. Positions are in whole pixels. */
interface BoardFrame {
  readonly heading: number;
  readonly date: string | null;
  readonly dateTop: number | null;
  readonly tabs: number | null;
  readonly picker: number | null;
  readonly pickerName: string | null;
  readonly content: number | null;
}

declare global {
  interface Window {
    boardFrames: Array<BoardFrame>;
  }
}

/** Records every frame that shows the board's heading, from before the page's code runs. */
const recordBoardFrames = () => {
  window.boardFrames = [];

  const top = (element: Element | null | undefined) =>
    element ? Math.round(element.getBoundingClientRect().top + window.scrollY) : null;

  const read = () => {
    const heading = [...document.querySelectorAll("main h1")].find(
      (h) => h.textContent === "Tasks",
    );

    if (heading) {
      const date = document.querySelector('[data-part="task-header"] p');
      const picker = document.querySelector(".task-view-picker button");

      const loading = [...document.querySelectorAll('main p[role="status"]')].find(
        (line) => line.textContent === "Loading tasks…",
      );

      window.boardFrames.push({
        heading: top(heading)!,
        date: date?.textContent ?? null,
        dateTop: top(date),
        tabs: top(document.querySelector('main [role="tablist"]')),
        picker: top(picker),
        pickerName:
          picker && getComputedStyle(picker).visibility !== "hidden" ? picker.textContent : null,
        content: top(loading ?? document.querySelector('[data-part="task-sections"]')),
      });
    }

    requestAnimationFrame(read);
  };

  requestAnimationFrame(read);
};

/** Waits until the browser has drawn what is on the page now. */
const drawn = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const boardReads = [
  /\/api\/task-views(?:\?|$)/u,
  /\/api\/members(?:\?|$)/u,
  /\/api\/tasks(?:\?|$)/u,
  /\/api\/task-occurrences\?/u,
];

/** Holds the board's reads so that each stage of loading is drawn before the next one. */
const holdBoardReads = async (page: Page) => {
  await page.unrouteAll({ behavior: "wait" });

  const holds = boardReads.map(() => ({
    gate: Promise.withResolvers<void>(),
    answered: Promise.withResolvers<void>(),
    asked: false,
  }));

  for (const [index, pattern] of boardReads.entries())
    await page.route(pattern, async (route) => {
      const hold = holds[index]!;
      hold.asked = true;
      await hold.gate.promise;
      await route.fulfill({ response: await route.fetch() });
      hold.answered.resolve();
    });

  return async () => {
    for (const hold of holds) {
      await drawn(page);
      hold.gate.resolve();

      if (hold.asked) await hold.answered.promise;
    }
  };
};

const onlyValues = <A>(values: ReadonlyArray<A | null>) => [
  ...new Set(values.filter((value) => value !== null)),
];

/** Nothing in the recorded frames changed its place, and the picker never showed a made-up name. */
const expectStillBoard = (frames: ReadonlyArray<BoardFrame>, viewName: string) => {
  expect(frames.filter((frame) => frame.date === null)).toEqual([]);

  for (const part of ["heading", "dateTop", "tabs", "picker", "content"] as const)
    expect({ part, positions: onlyValues(frames.map((frame) => frame[part])) }).toEqual({
      part,
      positions: [expect.any(Number)],
    });

  expect(onlyValues(frames.map((frame) => frame.pickerName))).toEqual([viewName]);
};

for (const [device, size, search] of [
  ["phone", { width: 390, height: 844 }, ""],
  ["wall", { width: 1920, height: 1080 }, "?density=wall"],
] as const)
  for (const range of ["day", "week"] as const)
    test(`keeps the ${range} board still from its first frame on a ${device}`, async ({
      page,
      request,
      emptyHousehold: origin,
    }) => {
      await page.setViewportSize(size);
      await addHouseholdMember(request, origin);
      await expect(
        await request.post(origin + "/api/tasks", {
          data: {
            id: "herbs",
            title: "Water herbs",
            position: 0,
            assignees: [],
            completion: "each",
            schedule: OnceSchedule.make({}),
            partsOfDay: [],
          },
        }),
      ).toBeOK();

      await expect(
        await request.post(origin + "/api/task-views", {
          data: {
            id: "shown",
            name: "Ours",
            groupBy: "member",
            layout: "columns",
            filter: {
              members: null,
              includeUnassigned: true,
              partsOfDay: null,
              showCompleted: true,
              showSkipped: false,
            },
            sort: "manual",
            range: range === "day" ? "today" : "week",
            position: 9,
          },
        }),
      ).toBeOK();

      const path = `${search}${search ? "&" : "?"}view=shown`;
      await page.addInitScript(recordBoardFrames);
      const task = page.getByRole("button", { name: "Water herbs", exact: true });
      const reads: Array<string> = [];

      page.on("request", (sent) => {
        if (sent.url().includes("/api/task-occurrences?")) reads.push(sent.url());
      });

      const settle = async (release: () => Promise<void>) => {
        await release();
        await expect(task).toBeVisible();
        await drawn(page);

        return page.evaluate(() => window.boardFrames);
      };

      let release = await holdBoardReads(page);
      await page.goto(origin + "/tasks" + path);
      expectStillBoard(await settle(release), "Ours");
      expect(reads).toHaveLength(1);

      await page.goto(origin + "/settings" + path);
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
      release = await holdBoardReads(page);
      await page.evaluate(() => (window.boardFrames = []));
      await page.getByRole("navigation").getByRole("link", { name: "Tasks" }).click();
      expectStillBoard(await settle(release), "Ours");

      const before = await page.evaluate(() => window.boardFrames.at(-1)!.date);
      await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
      await page.evaluate(() => {
        const now = Date.now.bind(Date);
        Date.now = () => now() + 7 * 86_400_000;
        window.boardFrames = [];
      });
      await page.getByRole("navigation").getByRole("link", { name: "Tasks" }).click();
      await expect(task).toBeVisible();
      await drawn(page);
      const returned = await page.evaluate(() => window.boardFrames);
      expect(returned.map((frame) => frame.date)).not.toContain(before);
      expect(returned.map((frame) => frame.date)).not.toContain(null);
    });
