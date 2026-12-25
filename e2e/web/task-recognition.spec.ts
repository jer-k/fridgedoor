import { expect, type APIRequestContext } from "@playwright/test";
import { Schema } from "effect";
import { Member } from "../../packages/domain/src/members.ts";
import { TaskRecognition } from "../../packages/domain/src/task-recognition.ts";
import { OnceSchedule, type TaskDetails } from "../../packages/domain/src/tasks.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

const member = { id: "ada", name: "Ada", colour: "#27634c" };

const target = {
  taskId: "dishes",
  occurrenceKey: "once",
  partOfDay: "evening",
  memberId: member.id,
};

const nextTarget = { ...target, taskId: "table", partOfDay: "afternoon" };

const timeZone = "America/Los_Angeles";

const readMember = Schema.decodeUnknownSync(Member);

const readCompletions = Schema.decodeUnknownSync(Schema.Array(TaskRecognition));

const readCompletion = Schema.decodeUnknownSync(TaskRecognition);

test.use({ locale: "en-US", timezoneId: timeZone });

async function createTask(
  request: APIRequestContext,
  origin: string,
  id: string,
  title: string,
  partOfDay: "evening" | "afternoon",
) {
  const details = {
    title,
    partsOfDay: [partOfDay],
    assignees: [member.id],
    completion: "each",
    position: 0,
    schedule: OnceSchedule.make({}),
  } satisfies TaskDetails;

  await expect(await request.post(`${origin}/api/tasks`, { data: { id, ...details } })).toBeOK();
}

async function read(request: APIRequestContext, url: string) {
  const response = await request.get(url);
  await expect(response).toBeOK();

  return readCompletions(await response.json());
}

async function setRecognition(
  request: APIRequestContext,
  url: string,
  { completedAt: _completedAt, starredAt: _starredAt, ...target }: TaskRecognition,
  starred: boolean,
) {
  const response = await request.put(url, { data: { ...target, starred } });
  await expect(response).toBeOK();

  return readCompletion(await response.json());
}

test("opens on demand, reviews on a 320px display and retries the same explicit write", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const collection = `${origin}/api/task-recognition`;
  const completions = `${origin}/api/task-completions?timeZone=${encodeURIComponent(timeZone)}`;
  await expect(await request.post(`${origin}/api/members`, { data: member })).toBeOK();
  await createTask(request, origin, "dishes", "Put dishes away", "evening");
  await createTask(request, origin, "table", "Set the table", "afternoon");
  await expect(await request.put(completions, { data: { ...target, status: "done" } })).toBeOK();
  await expect(
    await request.put(completions, { data: { ...nextTarget, status: "done" } }),
  ).toBeOK();

  const requests: string[] = [];
  const writes: Array<string | null> = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.route(collection, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();

      return;
    }

    writes.push(route.request().postData());

    if (writes.length === 1 || writes.length === 3) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.goto(`${origin}/settings`);
  await expect(page.getByText(/^Connected · (sqlite|pg)$/)).toBeVisible();
  expect(requests).not.toContain(collection);

  const trigger = page.getByRole("button", { name: "Review stars" });
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Household stars" });
  await expect(dialog.getByRole("heading", { name: "Household stars" })).toBeFocused();
  const totals = dialog.getByRole("list", { name: "Stars by member" });
  await expect(totals.getByRole("listitem")).toHaveText("Ada0 stars");
  const rows = dialog.getByRole("list", { name: "Completed personal tasks" });
  const dishRow = rows.getByRole("listitem").filter({ hasText: "Put dishes away" });
  await expect(dishRow).toContainText("Evening");
  await expect(dishRow).toContainText("0 stars credited");
  await expect(dishRow.getByRole("time")).toHaveAttribute("datetime", /T.*Z$/);

  const review = dishRow.getByRole("button", { name: "Review Put dishes away for Ada" });
  await review.press("Enter");
  await expect(dialog.getByRole("heading", { name: "Award one star?" })).toBeFocused();
  expect(writes).toHaveLength(0);
  const award = dialog.getByRole("button", { name: "Award 1 star", exact: true });
  await award.dblclick();
  await expect(dialog.getByRole("alert")).toContainText("Couldn’t confirm the change");
  expect(writes).toHaveLength(1);

  await dialog.getByRole("button", { name: "Retry award" }).tap();
  await expect(dialog.getByRole("status")).toHaveText("Star awarded.");
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe(writes[0]);
  await expect(dialog.getByRole("button", { name: "Remove star" })).toHaveCount(0);

  await dialog.getByRole("button", { name: "Back", exact: true }).press("Enter");
  await expect(review).toBeFocused();
  await expect(totals.getByRole("listitem")).toHaveText("Ada1 star");
  const awarded = await read(request, collection);
  const starred = awarded.find(({ taskId }) => taskId === target.taskId);
  expect(starred?.starredAt).toBeTruthy();
  expect(awarded.find(({ taskId }) => taskId === "table")?.starredAt).toBeNull();

  await review.tap();
  await dialog.getByRole("button", { name: "Remove star", exact: true }).tap();
  await expect(dialog.getByRole("alert")).toContainText("Couldn’t confirm the change");
  await dialog.getByRole("button", { name: "Retry removal" }).tap();
  await expect(dialog.getByRole("status")).toHaveText("Star removed.");
  expect(writes).toHaveLength(4);
  expect(writes[3]).toBe(writes[2]);
  const after = (await read(request, collection)).find(({ taskId }) => taskId === target.taskId);
  expect(after?.starredAt).toBeNull();
  expect(after?.completionVersion).toBe(starred?.completionVersion);
  await dialog.getByRole("button", { name: "Back", exact: true }).press("Enter");
  await dialog.getByRole("button", { name: "Close" }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(requests.filter((url) => url === `${origin}/api/changes`)).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("keeps review stale through a server conflict, re-completion and member ID reuse @pg", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const collection = `${origin}/api/task-recognition`;
  const completions = `${origin}/api/task-completions`;
  const created = await request.post(`${origin}/api/members`, { data: member });
  await expect(created).toBeOK();
  const { version } = readMember(await created.json());
  await createTask(request, origin, "dishes", "Put dishes away", "evening");

  const complete = () =>
    request.put(completions, { params: { timeZone }, data: { ...target, status: "done" } });

  await expect(await complete()).toBeOK();
  const [initial] = await read(request, collection);

  if (initial === undefined) throw new Error("Expected the original completion to be reviewable");

  const credited = await setRecognition(request, collection, initial, true);
  let intercepted = 0;
  await page.route(collection, async (route) => {
    if (route.request().method() === "PUT") {
      intercepted++;
      const removed = await setRecognition(request, collection, credited, false);
      await setRecognition(request, collection, removed, true);
      const response = await route.fetch();
      expect(response.status()).toBe(409);
      await route.fulfill({ response });
    } else {
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${origin}/settings?density=wall`);
  await page.getByRole("button", { name: "Review stars" }).tap();
  const dialog = page.getByRole("dialog", { name: "Household stars" });
  const review = dialog.getByRole("button", { name: "Review Put dishes away for Ada" });
  await expect(review).toHaveCSS("min-block-size", "56px");
  await review.tap();
  const remove = dialog.getByRole("button", { name: "Remove star", exact: true });
  await remove.tap();
  await expect(dialog.getByRole("alert")).toContainText("Go back and review");
  expect(intercepted).toBe(1);
  await expect(remove).toBeDisabled();
  await dialog.getByRole("button", { name: "Back", exact: true }).tap();
  await review.tap();
  await expect(remove).toBeEnabled();

  await expect(await request.delete(completions, { params: { ...target, timeZone } })).toBeOK();
  await expect(await complete()).toBeOK();
  await expect(dialog.getByRole("alert")).toContainText("Go back and review");
  await expect(remove).toBeDisabled();
  await dialog.getByRole("button", { name: "Back", exact: true }).tap();
  await expect(dialog.getByText("0 stars credited")).toBeVisible();
  await review.tap();
  await expect(dialog.getByRole("button", { name: "Award 1 star" })).toBeEnabled();

  await expect(
    await request.delete(`${origin}/api/members/${member.id}`, { params: { version } }),
  ).toBeOK();
  await expect(
    await request.post(`${origin}/api/members`, { data: { ...member, name: "New Ada" } }),
  ).toBeOK();
  await expect(dialog.getByRole("alert")).toContainText("Go back and review");
  await dialog.getByRole("button", { name: "Back", exact: true }).tap();
  await expect(dialog.getByRole("heading", { name: "Completed personal tasks" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: /Review Put dishes away/ })).toHaveCount(0);
  await expect(dialog.getByRole("list", { name: "Stars by member" })).toContainText("New Ada");
  expect(intercepted).toBe(1);
});

test("sets no star when Review is double-clicked on a tablet", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const completions = `${origin}/api/task-completions?timeZone=${encodeURIComponent(timeZone)}`;
  await expect(await request.post(`${origin}/api/members`, { data: member })).toBeOK();
  await createTask(request, origin, "dishes", "Put dishes away", "evening");
  await createTask(request, origin, "table", "Set the table", "afternoon");
  await expect(await request.put(completions, { data: { ...target, status: "done" } })).toBeOK();
  await expect(
    await request.put(completions, { data: { ...nextTarget, status: "done" } }),
  ).toBeOK();

  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${origin}/settings`);
  await page.getByRole("button", { name: "Review stars" }).click();
  const dialog = page.getByRole("dialog", { name: "Household stars" });
  const reviews = dialog.getByRole("button", { name: /^Review / });
  await expect(reviews).toHaveCount(2);
  await reviews.last().dblclick();

  await expect(dialog.getByRole("heading", { name: "Award one star?" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Award 1 star" })).toBeEnabled();
  const stars = await read(request, `${origin}/api/task-recognition`);
  expect(stars.map(({ starredAt }) => starredAt)).toEqual([null, null]);
});

test("keeps focus on the action when a chosen completion's load fails and recovers", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const completions = `${origin}/api/task-completions?timeZone=${encodeURIComponent(timeZone)}`;
  await expect(await request.post(`${origin}/api/members`, { data: member })).toBeOK();
  await createTask(request, origin, "dishes", "Put dishes away", "evening");
  await expect(await request.put(completions, { data: { ...target, status: "done" } })).toBeOK();
  let failRead = false;
  await page.route(`${origin}/api/task-recognition`, (route) =>
    failRead ? route.fulfill({ status: 503 }) : route.continue(),
  );

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${origin}/settings`);
  await page.getByRole("button", { name: "Review stars" }).click();
  const dialog = page.getByRole("dialog", { name: "Household stars" });
  const refresh = dialog.getByRole("button", { name: "Refresh" });
  const award = dialog.getByRole("button", { name: "Award 1 star" });
  const back = dialog.getByRole("button", { name: "Back", exact: true });
  const close = dialog.getByRole("button", { name: "Close", exact: true });

  await dialog.getByRole("button", { name: /^Review / }).click();
  await expect(close).toHaveCount(0);
  await expect(refresh).toHaveCount(0);
  await award.focus();

  failRead = true;
  await createTask(request, origin, "table", "Set the table", "afternoon");
  await expect(dialog.getByRole("alert")).toContainText("Couldn’t load");
  await expect(refresh).toBeFocused();
  await expect(award).toBeDisabled();

  await failReadsUntilNextClick(page, "/api/task-recognition");
  failRead = false;
  await refresh.press("Enter");
  await expect(award).toBeFocused();
  await expect(award).toBeEnabled();
  await expect(refresh).toHaveCount(0);

  await back.press("Enter");
  await expect(close).toBeVisible();
  await expect(refresh).toBeVisible();
  await close.press("Enter");
  await expect(dialog).toBeHidden();
});
