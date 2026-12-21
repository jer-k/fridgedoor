import { expect, type APIRequestContext } from "@playwright/test";
import { Schema } from "effect";
import { AllowanceChore, AllowanceEntry } from "../../packages/domain/src/allowances.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";
import { viewports } from "../support/viewports.ts";

test.use({ locale: "en-US", hasTouch: true });

const choreTitle = "Put away the dishes and wipe down the kitchen counter";

const member = { id: "ada", name: "Ada Rose", colour: "#27634c" };

const task = {
  id: "dishes",
  title: choreTitle,
  assignees: [member.id],
  completion: "each",
  partsOfDay: ["evening"],
  schedule: OnceSchedule.make({}),
  position: 0,
};

const overview = Schema.decodeUnknownSync(Schema.Struct({ chores: Schema.Array(AllowanceChore) }));

const history = Schema.decodeUnknownSync(Schema.Struct({ entries: Schema.Array(AllowanceEntry) }));

async function setup(request: APIRequestContext, origin: string) {
  await expect(await request.post(origin + "/api/members", { data: member })).toBeOK();
  await expect(await request.post(origin + "/api/tasks", { data: task })).toBeOK();
}

async function complete(request: APIRequestContext, origin: string) {
  await expect(
    await request.put(origin + "/api/task-completions?timeZone=UTC", {
      data: {
        taskId: task.id,
        occurrenceKey: "once",
        partOfDay: "evening",
        memberId: member.id,
        status: "done",
      },
    }),
  ).toBeOK();
}

test("reviews and retries an allowance posting before recording a separate payment @pg", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await page.setViewportSize({ width: 320, height: 600 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto(origin + "/settings");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "22px";
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Manage allowances").tap();
  await button("Edit weekly rate").press("Enter");
  await expect(page.getByRole("dialog").getByRole("heading")).toBeFocused();
  await page.getByRole("textbox", { name: "Amount in minor units" }).fill("500");
  await button("Save rate").tap();
  await expect(page.getByText("Weekly allowance saved.")).toBeVisible();

  await page.getByText("Chore bonuses", { exact: true }).tap();
  await button("Edit bonus").press("Enter");
  await page.getByRole("textbox", { name: "Amount in minor units" }).fill("225");
  await button("Save bonus").tap();
  await expect(page.getByText("Chore bonus saved.")).toBeVisible();

  await complete(request, origin);
  const candidate = page.getByRole("checkbox", { name: new RegExp(choreTitle) });
  await expect(candidate).toBeVisible();
  await candidate.press("Space");
  const review = button("Review selected earnings");
  await review.press("Enter");
  await expect(page.getByRole("dialog", { name: "Approve earnings" })).toContainText(choreTitle);
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();

  const writes: Array<string | null> = [];
  const approvals = origin + "/api/allowance-approvals";
  await page.route(approvals, async (route) => {
    writes.push(route.request().postData());

    if (writes.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();

      return;
    }

    await route.continue();
  });

  await review.tap();
  expect(writes).toEqual([]);
  await button("Confirm approval").press("Enter");
  await button("Retry same request").tap();
  await expect(page.getByText("Selected earnings approved.")).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe(writes[0]);

  await button("Mark paid").tap();
  const payment = page.getByRole("dialog", { name: "Record payment" });
  await expect(payment).toContainText("225 minor units");

  const readHistory = async () =>
    history(await (await request.get(origin + "/api/allowance-history")).json());

  expect((await readHistory()).entries.map((entry) => entry.amountMinor)).toEqual([225]);
  await button("Confirm paid").press("Enter");
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  expect((await readHistory()).entries.map((entry) => entry.amountMinor)).toEqual([-225, 225]);

  await page.getByText("Allowance history", { exact: true }).tap();
  await page
    .getByRole("listitem")
    .filter({ hasText: choreTitle })
    .getByRole("button", { name: "Correct entry" })
    .tap();
  await page.getByRole("textbox", { name: "Reason" }).fill("Bonus entered for the wrong chore");
  await button("Confirm correction").press("Enter");
  await expect(page.getByText("Correction recorded.")).toBeVisible();
  await expect(page.getByText("225 credit", { exact: true })).toBeVisible();
  expect((await readHistory()).entries).toHaveLength(3);
});

test("fits the earnings review and dialog at phone, tablet and wall sizes", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  const [rule] = overview(await (await request.get(origin + "/api/allowances")).json()).chores;

  if (rule === undefined) throw new Error("Expected a personal chore bonus setting");

  await expect(
    await request.put(origin + "/api/allowance-chores/" + task.id, {
      data: { amountMinor: 225, version: rule.version },
    }),
  ).toBeOK();
  await complete(request, origin);

  const sizes = [{ width: 320, height: 600 }, ...viewports];

  for (const { width, height } of sizes) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({
      colorScheme: width <= 390 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    await page.goto(origin + (width >= 1920 ? "/settings?density=wall" : "/settings"));

    if (width === 320)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "22px";
      });

    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Manage allowances").tap();
    const candidate = page.getByRole("checkbox", { name: new RegExp(choreTitle) });
    await candidate.check();
    await button("Review selected earnings").press("Enter");
    const dialog = page.getByRole("dialog", { name: "Approve earnings" });
    await expect(dialog).toContainText(choreTitle);
    await expect(button("Confirm approval")).toHaveCSS(
      "min-height",
      width >= 1920 ? "56px" : "44px",
    );
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    const bounds = await dialog.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? width) + (bounds?.width ?? width)).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(button("Review selected earnings")).toBeFocused();
  }
});
