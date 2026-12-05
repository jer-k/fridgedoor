import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";

async function addHouseholdMember(request: APIRequestContext) {
  const id = randomUUID();

  const response = await request.post("/api/members", {
    data: { id, name: `Housemate ${id.slice(0, 8)}`, colour: "#27634c" },
  });

  expect(response.ok()).toBe(true);
}

test("finishes, undoes and skips tasks, switches views and receives live changes", async ({
  page,
  request,
}, testInfo) => {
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
      await request.post("/api/members", {
        data: { id: memberId, name: member, colour: "#33875e" },
      })
    ).ok(),
  ).toBe(true);
  expect((await request.post("/api/tasks", { data: task })).ok()).toBe(true);
  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";

  await page.goto(`/tasks?view=by-person${density}`);

  const toggle = page.getByRole("button", {
    name: `Mark ${title} done for ${member}`,
    exact: true,
  });

  const undo = page.getByRole("button", { name: `Undo ${title} for ${member}`, exact: true });
  await expect(toggle).toBeVisible();
  await toggle.tap();
  await expect(undo).toHaveAttribute("aria-pressed", "true");
  await expect(undo).toBeEnabled();
  await page.reload();
  await expect(undo).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row.getByText(`Done by ${member}`, { exact: true })).toBeVisible();

  await undo.tap();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: `Actions for ${title} for ${member}` }).tap();
  await page.getByRole("menuitem", { name: "Skip" }).tap();
  await expect(toggle).toBeDisabled();
  await expect(row.getByText("Skipped")).toBeVisible();

  await page.getByRole("tab", { name: "By time of day" }).tap();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "by-time-of-day" &&
      (!density || url.searchParams.get("density") === "wall"),
  );
  await expect(page.getByRole("heading", { name: "Morning", exact: true })).toBeVisible();
  await expect(row.getByText(member, { exact: true })).toBeVisible();

  const liveTitle = `Pack lunch ${id.slice(0, 8)}`;
  expect(
    (
      await request.post("/api/tasks", {
        data: { ...task, title: liveTitle, id: `live-${id}`, partsOfDay: ["afternoon"] },
      })
    ).ok(),
  ).toBe(true);
  await expect(page.getByText(liveTitle, { exact: true })).toBeVisible();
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

test("creates, edits and deletes tasks and saved views", async ({ page, request }) => {
  const suffix = randomUUID().slice(0, 8);
  const title = `Wash towels ${suffix}`;
  const updated = `Fold towels ${suffix}`;
  const name = `Chores ${suffix}`;
  const renamed = `Weekly chores ${suffix}`;

  await addHouseholdMember(request);
  await page.goto("/tasks?view=by-person");
  await page.getByRole("button", { name: "Add task", exact: true }).tap();

  const task = page.getByRole("dialog", { name: "Add task" });
  await task.getByRole("button", { name: "Save task" }).tap();
  await expect(task.getByRole("alert")).toHaveText("Enter a title.");
  await task.getByRole("textbox", { name: "Title" }).fill(title);
  await task.getByRole("button", { name: "Laundry" }).tap();
  await task.getByRole("combobox", { name: "Repeat" }).selectOption("daily");
  await task.getByRole("combobox", { name: "Time of day" }).selectOption("parts");
  await task.getByRole("button", { name: "Evening" }).tap();
  await task.getByRole("button", { name: "Save task" }).tap();

  await page.getByRole("button", { name: title, exact: true }).tap();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  await expect(edit.getByRole("combobox", { name: "Repeat" })).toHaveValue("daily");
  await expect(edit.getByRole("button", { name: "Evening" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await edit.getByRole("textbox", { name: "Title" }).fill(updated);
  await edit.getByRole("button", { name: "Save task" }).tap();
  await page.getByRole("button", { name: updated, exact: true }).tap();
  await edit.getByRole("button", { name: "Delete task" }).tap();
  await page
    .getByRole("alertdialog", { name: "Delete task?" })
    .getByRole("button", { name: "Confirm delete" })
    .tap();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("button", { name: updated, exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Views", exact: true }).tap();
  await page.getByRole("menuitem", { name: "Add view" }).tap();
  const add = page.getByRole("dialog", { name: "Add view" });
  await add.getByRole("textbox", { name: "View name" }).fill(name);
  await add.getByRole("combobox", { name: "Group by" }).selectOption("due");
  await add.getByRole("combobox", { name: "Layout" }).selectOption("list");
  await add.getByRole("combobox", { name: "Sort by" }).selectOption("title");
  await add.getByRole("combobox", { name: "Date range" }).selectOption("week");
  await add.getByRole("checkbox", { name: "Show completed tasks" }).uncheck();
  await add.getByRole("button", { name: "Save view" }).tap();

  await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const views = await (await request.get("/api/task-views")).json();
  const saved = views.find((entry: { name: string }) => entry.name === name);
  expect(saved).toMatchObject({
    groupBy: "due",
    layout: "list",
    sort: "title",
    range: "week",
    filter: { showCompleted: false },
  });
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === saved.id);

  await page.getByRole("button", { name: "Views", exact: true }).tap();
  await page.getByRole("menuitem", { name: "Edit view" }).tap();
  const settings = page.getByRole("dialog", { name: "Edit view" });
  await expect(settings.getByRole("combobox", { name: "Date range" })).toHaveValue("week");
  await settings.getByRole("textbox", { name: "View name" }).fill(renamed);
  await settings.getByRole("button", { name: "Save view" }).tap();
  await expect(page.getByRole("tab", { name: renamed, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("button", { name: "Views", exact: true }).tap();
  await page.getByRole("menuitem", { name: "Edit view" }).tap();
  await settings.getByRole("button", { name: "Delete view" }).tap();
  await page
    .getByRole("alertdialog", { name: "Delete view?" })
    .getByRole("button", { name: "Confirm delete" })
    .tap();
  await expect(settings).toHaveCount(0);
  await expect(page.getByRole("tab", { name: renamed, exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "By person" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "by-person");
});

test("saves the draft on retry after another device edits the task", async ({ page, request }) => {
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

  const created = await request.post("/api/tasks", { data: { id, ...details } });
  expect(created.ok()).toBe(true);
  const { version } = await created.json();

  await page.goto("/tasks?view=by-person");
  await page.getByRole("button", { name: title, exact: true }).tap();
  const editor = page.getByRole("dialog", { name: "Edit task" });
  const input = editor.getByRole("textbox", { name: "Title" });
  await input.fill(draft);

  const remote = await request.put(`/api/tasks/${id}`, {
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
  const saved = await request.get("/api/tasks");
  expect(saved.ok()).toBe(true);
  const current = (await saved.json()).find((entry: { id: string }) => entry.id === id);

  const removed = await request.delete(
    `/api/tasks/${id}?version=${encodeURIComponent(current.version)}`,
  );

  expect(removed.ok()).toBe(true);
  await expect(editor.getByRole("alert")).toHaveText("This task was deleted on another device.");
  await expect(editor.getByRole("button")).toHaveText(["Close"]);
  await editor.getByRole("button", { name: "Close" }).tap();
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

test("toggles settled ordering, keeps completion feedback and restores order on undo on a phone", async ({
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
  await page.getByRole("button", { name: "Views", exact: true }).tap();
  const viewsMenu = page.getByRole("menu", { name: "Views" });
  await expectMenuWithoutNativeChrome(viewsMenu);
  await viewsMenu.getByRole("menuitem", { name: "Edit view" }).tap();
  const settings = page.getByRole("dialog", { name: "Edit view" });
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
  const toggle = page.getByRole("button", { name: `Mark ${first} done for ${member}` });
  const undo = page.getByRole("button", { name: `Undo ${first} for ${member}` });
  await toggle.tap();
  await expect(undo).toHaveAttribute("aria-pressed", "true");
  await expect(titles).toHaveText([second, first]);
  await expect(undo).toBeEnabled();
  await undo.tap();
  await expect(titles).toHaveText([first, second]);
});
