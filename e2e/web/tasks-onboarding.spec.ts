import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { OnceSchedule, Task, type TaskDetails } from "../../packages/domain/src/tasks.ts";
import { test as base } from "../support/isolated-household.ts";
import { settledSheet } from "../support/settled-sheet.ts";

async function createTask(request: APIRequestContext, origin: string, id: string, title: string) {
  const response = await request.post(`${origin}/api/tasks`, {
    data: {
      id,
      title,
      assignees: [],
      completion: "any",
      schedule: OnceSchedule.make({}),
      partsOfDay: [],
      position: 0,
    } satisfies TaskDetails & { id: string },
  });

  await expect(response).toBeOK();

  return Schema.decodeUnknownSync(Task)(await response.json());
}

async function expectOnboarding(page: Page) {
  await expect(page.getByRole("link", { name: "Add household members" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add task", exact: true })).toHaveCount(0);
}

const test = base.extend<{ lastTask: Task }>({
  lastTask: async ({ page, request, emptyHousehold }, use) => {
    await page.goto(`${emptyHousehold}/tasks?view=by-person`);
    await expectOnboarding(page);
    const task = await createTask(request, emptyHousehold, "wash-towels", "Wash towels");

    await expect(page.getByRole("button", { name: task.title, exact: true })).toBeVisible();
    await use(task);
  },
});

async function deleteTask(request: APIRequestContext, origin: string, task: Task) {
  const response = await request.delete(`${origin}/api/tasks/${task.id}`, {
    params: { version: task.version },
  });

  await expect(response).toBeOK();
}

async function expectEditorStaysClosed(page: Page, request: APIRequestContext, origin: string) {
  await expectOnboarding(page);
  const task = await createTask(request, origin, "fold-towels", "Fold towels");
  await expect(page.getByRole("button", { name: task.title, exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
}

test("keeps the edit task deletion notice open when the last task is deleted remotely", async ({
  page,
  request,
  emptyHousehold,
  lastTask,
}) => {
  await page.getByRole("button", { name: lastTask.title, exact: true }).tap();
  const editor = page.getByRole("dialog", { name: "Edit task" });
  await settledSheet(editor);
  await editor.getByRole("textbox", { name: "Title" }).fill("Wash guest towels");

  await deleteTask(request, emptyHousehold, lastTask);

  await expect(editor.getByRole("alert")).toHaveText("This task was deleted on another device.");
  await expect(editor.getByRole("button")).toHaveCount(2);
  await expect(editor.getByRole("button", { name: "Close", exact: true })).toHaveCount(2);
  await editor.getByRole("button", { name: "Close", exact: true }).last().tap();
  await expectEditorStaysClosed(page, request, emptyHousehold);
});

test("keeps a new task draft open when the last task is deleted remotely", async ({
  page,
  request,
  emptyHousehold,
  lastTask,
}) => {
  await page.getByRole("button", { name: "Add task", exact: true }).tap();
  const editor = page.getByRole("dialog", { name: "Add task" });
  await settledSheet(editor);
  const title = editor.getByRole("textbox", { name: "Title" });
  await title.fill("My task draft");

  await deleteTask(request, emptyHousehold, lastTask);
  await expect(page.getByText(lastTask.title, { exact: true })).toHaveCount(0);
  await expect(title).toHaveValue("My task draft");
  await editor.getByRole("button", { name: "Cancel" }).tap();
  await expectEditorStaysClosed(page, request, emptyHousehold);
});

for (const action of ["Add view", "Edit view"]) {
  test(`keeps the ${action} draft open when the last task is deleted remotely`, async ({
    page,
    request,
    emptyHousehold,
    lastTask,
  }) => {
    await page.getByRole("button", { name: /^Board view:/ }).tap();
    await page.getByRole("menuitem", { name: action, exact: true }).tap();
    const editor = page.getByRole("dialog", { name: action });
    await settledSheet(editor);
    const name = editor.getByRole("textbox", { name: "View name" });
    await name.fill("My view draft");

    await deleteTask(request, emptyHousehold, lastTask);
    await expect(page.getByText(lastTask.title, { exact: true })).toHaveCount(0);
    await expect(name).toHaveValue("My view draft");
    await editor.getByRole("button", { name: "Cancel" }).tap();
    await expectEditorStaysClosed(page, request, emptyHousehold);
  });
}
