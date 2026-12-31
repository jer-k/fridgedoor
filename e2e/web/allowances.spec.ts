import { devices, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { Predicate, Schema } from "effect";
import { AllowanceChore, AllowanceEntry } from "../../packages/domain/src/allowances.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";
import { viewports } from "../support/viewports.ts";
import { settledSheet } from "../support/settled-sheet.ts";
import { asked, captureBack, measure } from "../support/discard-question.ts";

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

/** Wait for the panels above to load so they cannot move the button during the tap. */
async function openAllowances(page: Page) {
  const open = page.getByRole("button", { name: "Manage allowances", exact: true });
  await expect(open).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0);
  await open.tap();
}

async function setBonus(request: APIRequestContext, origin: string, id: string, amountMinor = 250) {
  const { chores } = overview(await (await request.get(origin + "/api/allowances")).json());
  const rule = chores.find(({ taskId }) => taskId === id);

  if (rule === undefined) throw new Error("Expected a personal chore bonus setting");
  await expect(
    await request.put(origin + "/api/allowance-chores/" + id, {
      data: { amountMinor, version: rule.version },
    }),
  ).toBeOK();
}

async function complete(
  request: APIRequestContext,
  origin: string,
  taskId = task.id,
  memberId = member.id,
) {
  await expect(
    await request.put(origin + "/api/task-completions?timeZone=America%2FLos_Angeles", {
      data: {
        taskId,
        occurrenceKey: "once",
        partOfDay: "evening",
        memberId,
        status: "done",
      },
    }),
  ).toBeOK();
}

test("asks about changed amounts and restores the input without posting", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id, 500);
  const writes: string[] = [];
  page.on("request", (event) => {
    if (event.method() !== "GET" && event.url().includes("/api/allowance"))
      writes.push(event.method());
  });
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto(origin + "/settings?density=wall");
  await openAllowances(page);
  await page.getByText("Chore bonuses", { exact: true }).tap();
  const edit = page.getByRole("button", { name: /^Edit bonus for/ });
  const dialog = page.getByRole("dialog", { name: "Edit chore bonus" });
  const amount = dialog.getByRole("textbox", { name: "Amount" });
  const { keep, discard, question } = asked(page);

  for (const same of ["5", "5,00"]) {
    await edit.tap();
    await expect(amount).toHaveValue("5.00");
    await amount.fill(same);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(question).toHaveCount(0);
  }

  await edit.tap();
  await amount.fill("6.25");
  await settledSheet(dialog);
  const position = await measure(amount);
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveValue("6.25");
  await expect.poll(() => measure(amount)).toEqual(position);
  await amount.fill("6.255");
  await dialog.getByRole("button", { name: "Close" }).tap();
  await expect(question).toBeVisible();
  await discard.tap();
  await expect(edit).toBeFocused();
  expect(writes).toEqual([]);
});

test.describe("weekly rate on Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks before losing a rate and Back again keeps it", async ({
    page,
    request,
    browserName,
    emptyHousehold: origin,
  }) => {
    test.skip(browserName !== "chromium", "Android delivers Back through CloseWatcher.");
    const back = await captureBack(page);
    await setup(request, origin);
    await page.goto(origin + "/settings");
    await openAllowances(page);
    await page.getByRole("button", { name: "Edit weekly rate for Ada Rose" }).tap();
    const amount = page.getByRole("textbox", { name: "Amount" });
    await amount.fill("5");
    await back();
    const { question } = asked(page);
    await expect(question).toBeVisible();
    await back();
    await expect(question).toHaveCount(0);
    await expect(amount).toHaveValue("5");
    await expect(amount).toBeFocused();
  });
});

test("reviews and retries an allowance posting before recording a separate payment", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  const otherTask = { ...task, id: `back ${crypto.randomUUID()}` };

  await expect(await request.post(origin + "/api/tasks", { data: otherTask })).toBeOK();
  await setBonus(request, origin, otherTask.id);
  await page.setViewportSize({ width: 320, height: 600 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto(origin + "/settings");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "22px";
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await openAllowances(page);
  await button("Edit weekly rate for Ada Rose").press("Enter");
  await expect(page.getByRole("dialog").getByRole("heading")).toBeFocused();
  await expect(page.getByRole("dialog")).toContainText(/starts Monday \d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole("dialog")).toContainText(
    /payable after approval starting Monday \d{4}-\d{2}-\d{2}/,
  );
  const rate = page.getByRole("textbox", { name: "Amount" });
  const description = await rate.getAttribute("aria-describedby");

  if (!description) throw new Error("Expected an amount hint");
  await rate.fill("");
  await page.keyboard.insertText("21474836.479");
  await expect(rate).toHaveValue("21474836.479");
  await expect(rate).toHaveAttribute("aria-invalid", "true");
  await expect(rate).toHaveAttribute("aria-describedby", description);
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await expect(rate).toHaveAccessibleDescription(/Enter 0\.00 to turn off the rate/);
  await expect(button("Save rate")).toBeDisabled();
  await rate.fill("5,00");
  await button("Save rate").press("Enter");
  await expect(page.getByText("Weekly allowance saved.")).toBeVisible();
  await expect(button("Edit weekly rate for Ada Rose")).toBeFocused();

  await page.getByText("Chore bonuses", { exact: true }).tap();

  for (const id of [task.id, otherTask.id]) {
    const row = page
      .getByRole("listitem")
      .filter({ has: button(`Edit bonus for ${choreTitle} · Chore ${id}`) });

    await expect(row.getByText("Ada Rose · evening", { exact: true })).toBeVisible();
    await expect(row.getByRole("button")).toHaveAccessibleDescription("Ada Rose · evening");
    await expect(row.getByText(`Chore ${id}`, { exact: true })).toBeVisible();
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }

  const spaced = button(`Edit bonus for ${choreTitle} · Chore ${otherTask.id}`);
  await spaced.press("Enter");
  await button("Close").press("Enter");
  await expect(spaced).toBeFocused();
  await spaced.press("Enter");
  await spaced.evaluate((element) => element.closest("details")?.removeAttribute("open"));
  await button("Close").press("Enter");
  await expect(
    page.getByRole("heading", { name: "Allowances", level: 3, exact: true }),
  ).toBeFocused();
  await page.getByText("Chore bonuses", { exact: true }).tap();
  const editBonus = button(`Edit bonus for ${choreTitle} · Chore dishes`);
  await editBonus.press("Enter");
  await expect(page.getByRole("dialog").getByText("Chore dishes", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Amount" }).fill("2.50");
  await button("Save bonus").press("Enter");
  await expect(page.getByText("Chore bonus saved.")).toBeVisible();

  await complete(request, origin);
  await complete(request, origin, otherTask.id);

  await test.step("require approval before turning the chore bonus off", async () => {
    await editBonus.press("Enter");
    await rate.fill("0.00");

    const denied = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        response.url().endsWith("/api/allowance-chores/dishes"),
    );

    await button("Save bonus").press("Enter");
    expect((await denied).status()).toBe(409);
    await expect(
      page.getByText(
        "Ada Rose has a bonus for this chore waiting for approval. Approve or decline it before turning the bonus off.",
        { exact: true },
      ),
    ).toBeFocused();
    await expect(rate).toHaveValue("0.00");
    await button("Close").press("Enter");
    await asked(page).discard.press("Enter");
    await expect(editBonus).toBeFocused();
  });

  for (const name of [/Chore dishes(?!-)/, new RegExp(`Chore ${otherTask.id}`)]) {
    const candidate = page.getByRole("checkbox", { name });

    await expect(candidate).toBeVisible();
    const label = candidate.locator("..");
    await expect(label).toContainText("America/Los_Angeles");
    await expect(label.locator("wbr")).toHaveCount(2);
    expect(await label.textContent()).toMatch(/\d:\d{2}:\d{2}\u00a0[AP]M/u);
    await candidate.press("Space");
    await expect(candidate).toBeChecked();
  }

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

  await review.focus();
  await page.keyboard.down("Enter");
  const confirmApproval = button("Confirm approval");

  await expect(confirmApproval).toBeVisible();
  await confirmApproval.focus();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(page.getByText("Press Confirm approval again to continue.")).toBeVisible();
  expect(writes).toEqual([]);
  await confirmApproval.press("Enter");
  await expect(button("Retry same request")).toBeVisible();
  await button("Close").press("Enter");
  const { question, keep } = asked(page, "close");
  await expect(question).toContainText("Your changes may already be saved.");
  await keep.press("Enter");
  await expect(button("Close")).toBeFocused();
  expect(writes).toHaveLength(1);
  await button("Retry same request").press("Enter");
  await expect(page.getByText("Selected earnings approved.")).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe(writes[0]);

  await test.step("turn the chore bonus off after approval", async () => {
    await editBonus.press("Enter");
    await rate.fill("0.00");
    await button("Save bonus").press("Enter");
    await expect(page.getByText("Chore bonus saved.")).toBeVisible();
    const { chores } = overview(await (await request.get(origin + "/api/allowances")).json());
    expect(chores.find(({ taskId }) => taskId === task.id)?.amountMinor).toBe(0);
  });

  await button("Mark paid for Ada Rose").tap();
  const payment = page.getByRole("dialog", { name: "Record payment" });
  await expect(payment).toContainText("5.00");

  const readHistory = async () =>
    history(await (await request.get(origin + "/api/allowance-history")).json());

  const beforePayment = (await readHistory()).entries;

  const back = beforePayment.find(
    ({ source }) => "taskId" in source && source.taskId === otherTask.id,
  );

  expect(back?.source).toMatchObject({ completionTimeZone: "America/Los_Angeles" });
  expect(beforePayment.map(({ amountMinor }) => amountMinor)).toEqual([250, 250]);
  await button("Confirm paid").press("Enter");
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  expect(
    (await readHistory()).entries.map((entry) => entry.amountMinor).toSorted((a, b) => a - b),
  ).toEqual([-500, 250, 250]);

  await page.getByText("Allowance history", { exact: true }).tap();
  await page
    .getByRole("listitem")
    .filter({ hasText: `Chore ${otherTask.id}` })
    .getByRole("button", { name: /Correct entry Put away/ })
    .tap();
  await page.getByRole("textbox", { name: "Reason" }).fill("Bonus entered for the wrong chore");
  await button("Confirm correction").press("Enter");
  await expect(page.getByText("Correction recorded.")).toBeVisible();
  await expect(page.getByText("2.50 credit", { exact: true })).toBeVisible();
  const corrected = (await readHistory()).entries;
  expect(corrected).toHaveLength(4);
  expect(corrected.find(({ source }) => "entryId" in source)?.source).toMatchObject({
    entryId: back?.id,
  });

  await button("Clear credit for Ada Rose").press("Enter");
  await page.getByRole("textbox", { name: "Reason" }).fill("Settled the household credit");
  await button("Confirm credit clearance").press("Enter");
  await expect(page.getByText("Credit cleared.", { exact: true })).toBeVisible();
});

test("fits the earnings review and dialog at phone, tablet and wall sizes", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id);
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
    await openAllowances(page);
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

test("explains both blocked removals, then requires fresh confirmation after declining a bonus", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id);
  await complete(request, origin);

  const deletes: string[] = [];

  page.on("request", (action) => {
    if (action.method() === "DELETE") deletes.push(new URL(action.url()).pathname);
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const editor = page.getByRole("dialog", { name: "Edit task" });

  const removeChore = async () => {
    await page.goto(origin + "/tasks");
    await button(choreTitle).tap();
    await settledSheet(editor);
    await editor.getByRole("button", { name: "Delete task" }).tap();
    await button("Confirm delete").tap();
  };

  const removeMember = async () => {
    await page.goto(origin + "/settings");
    await button("Edit Ada Rose").tap();
    await button("Remove member").tap();
    await button("Confirm removal").tap();
  };

  await removeChore();
  await expect(editor.getByText(/Review Ada Rose in Settings → Allowances/)).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await editor.getByRole("button", { name: "Cancel", exact: true }).tap();
  await removeMember();
  await expect(page.getByText(/Review Ada Rose in Settings → Allowances/)).toBeVisible();
  await openAllowances(page);
  await page.getByRole("checkbox", { name: /Chore dishes/ }).check();
  await button("Review decline").tap();
  await expect(page.getByRole("dialog", { name: "Decline earnings" })).toContainText("2.50");
  await page.getByRole("textbox", { name: "Reason" }).fill("Already covered by a weekly allowance");
  await button("Close").press("Enter");
  await asked(page).keep.press("Enter");
  await expect(button("Close")).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Reason" })).toHaveValue(
    "Already covered by a weekly allowance",
  );
  await button("Confirm decline").press("Enter");
  await expect(page.getByText("Selected earnings declined.")).toBeVisible();
  await page.getByText("Allowance history", { exact: true }).tap();
  await expect(page.getByText(/^Declined earning · Put away/)).toBeVisible();
  await expect(page.getByText("Decline offset", { exact: true })).toBeVisible();

  const pair = ["/api/tasks/dishes", "/api/members/ada"];

  expect(deletes).toEqual(pair);
  await removeChore();
  await expect(editor).toHaveCount(0);
  await expect(button(choreTitle)).toHaveCount(0);
  await removeMember();
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();
  expect(deletes).toEqual([...pair, ...pair]);
});

test("requires a fresh touch after opening the approval dialog @phone", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  test.skip(browserName !== "chromium", "Uses Chromium native touch dispatch.");
  await setup(request, origin);
  await setBonus(request, origin, task.id);
  await complete(request, origin);
  const approvals: string[] = [];
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  page.on("request", (event) => {
    if (event.method() === "POST" && event.url().endsWith("/api/allowance-approvals"))
      approvals.push(event.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(origin + "/settings");
  await openAllowances(page);
  await page.getByRole("checkbox", { name: /Chore dishes/ }).check();
  const review = button("Review selected earnings");
  await review.scrollIntoViewIfNeeded();
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await review.tap();
  const confirm = button("Confirm approval");
  await expect(confirm).toBeVisible();
  await page.clock.fastForward(150);

  const point = await confirm.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;

    if (!element.contains(document.elementFromPoint(x, y)))
      throw new Error("Confirmation is covered");

    return { x, y };
  });

  const touch = await page.context().newCDPSession(page);

  try {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.clock.fastForward(500);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await page.clock.resume();
    await touch.detach();
  }

  await expect(page.getByText("Press Confirm approval again to continue.")).toBeVisible();
  expect(approvals).toHaveLength(0);
  await confirm.tap();
  await expect(page.getByText("Selected earnings approved.")).toBeVisible();
  expect(approvals).toHaveLength(1);
});

/** Make every later frame arrive late, so that late focus work shows up. */
async function delayFrames(page: Page, delay: number) {
  await page.evaluate((ms) => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) => window.setTimeout(() => frame(run), ms);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  }, delay);
}

test("leaves focus where it moved after closing a dialog with frames 240 ms late", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id);
  await complete(request, origin);
  await page.goto(origin + "/settings");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await openAllowances(page);
  await page.getByText("Chore bonuses", { exact: true }).tap();
  const editBonus = button(`Edit bonus for ${choreTitle} · Chore dishes`);
  const checkbox = page.getByRole("checkbox", { name: new RegExp(choreTitle) });

  const delay = 240;

  const moveOnAfterClose = async (returnsTo: Locator) => {
    await button("Close").focus();
    await delayFrames(page, delay);
    await page.keyboard.press("Enter");
    await expect(returnsTo).toBeFocused();
    await checkbox.focus();
    await page.keyboard.press("Space");
    await page.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), delay * 3 + 400);
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };

  await editBonus.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await moveOnAfterClose(editBonus);

  await checkbox.press("Space");
  await editBonus.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await editBonus.evaluate((element) => element.closest("details")?.removeAttribute("open"));
  await moveOnAfterClose(page.getByRole("heading", { name: "Allowances", level: 3, exact: true }));
});

test("returns focus to the opening button when the page is still inert as the dialog closes", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id);
  await complete(request, origin);
  await page.goto(origin + "/settings");
  await openAllowances(page);
  await page.getByRole("checkbox", { name: new RegExp(choreTitle) }).check();
  const review = page.getByRole("button", { name: "Review selected earnings", exact: true });
  await review.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await review.evaluate((button) => {
    const actions = button.parentElement!;
    actions.inert = true;

    const release = () => {
      if (document.querySelector("[role=dialog] button") === null) actions.inert = false;
      else requestAnimationFrame(release);
    };

    requestAnimationFrame(release);
  });
  await page.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(review).toBeFocused();
});

test("returns focus to Allowances when a peer settles an open confirmation", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setup(request, origin);
  await setBonus(request, origin, task.id);
  await complete(request, origin);
  const peer = await page.context().newPage();

  const review = async (tab: typeof page) => {
    await tab.goto(origin + "/settings");
    const button = (name: string) => tab.getByRole("button", { name, exact: true });
    await openAllowances(tab);
    await tab.getByRole("checkbox", { name: new RegExp(choreTitle) }).check();
    await button("Review selected earnings").press("Enter");
    await expect(button("Confirm approval")).toBeVisible();

    return button;
  };

  const first = await review(page);
  const second = await review(peer);
  await second("Confirm approval").press("Enter");
  await expect(peer.getByText("Selected earnings approved.")).toBeVisible();
  await page.bringToFront();
  await expect(page.getByText("No earnings are waiting for approval.")).toBeVisible();
  await first("Close").press("Enter");
  const place = page.getByRole("heading", { name: "Allowances", level: 3, exact: true });
  await expect(place).toBeFocused();
  await expect(place).toBeInViewport({ ratio: 1 });
  const pay = first("Mark paid for Ada Rose");
  await pay.press("Enter");
  await second("Mark paid for Ada Rose").press("Enter");
  await second("Confirm paid").press("Enter");
  await expect(peer.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByText("Mark paid", { exact: true })).toHaveCount(0);
  await peer.getByText("Allowance history", { exact: true }).click();
  await peer.getByRole("button", { name: /^Correct entry Payment for/ }).press("Enter");
  await peer.getByRole("textbox", { name: "Reason" }).fill("Recorded on the wrong day");
  await second("Confirm correction").press("Enter");
  await expect(peer.getByText("Correction recorded.")).toBeVisible();
  await peer.close();
  await page.bringToFront();
  await expect(page.getByText("Mark paid", { exact: true })).toBeVisible();
  await first("Close").press("Enter");
  await expect(pay).toBeFocused();
  await page.route("**/api/allowance-payments", async (route) => {
    await expect(await route.fetch()).toBeOK();
    await route.abort();
  });
  await first("Mark paid for Ada Rose").press("Enter");
  await first("Confirm paid").press("Enter");
  await expect(first("Retry same request")).toBeVisible();
  await first("Close").press("Enter");
  const { question, close } = asked(page, "close");
  await expect(question).toContainText("Your changes may already be saved.");
  await close.press("Enter");
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
  await expect(place).toBeFocused();
  await expect(place).toBeInViewport({ ratio: 1 });
  await expect(first("Mark paid for Ada Rose")).toHaveCount(0);
});

test("distinguishes members with the same name and balance throughout payment and correction", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const ids = ["alex-a", "alex-b"];

  for (const id of ids) {
    await expect(
      await request.post(origin + "/api/members", { data: { ...member, id, name: "Alex" } }),
    ).toBeOK();
  }

  await expect(
    await request.post(origin + "/api/tasks", { data: { ...task, assignees: ids } }),
  ).toBeOK();
  await setBonus(request, origin, task.id, 500);

  for (const id of ids) await complete(request, origin, task.id, id);

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(origin + "/settings");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await openAllowances(page);
  const picker = page.getByRole("combobox", { name: "Member", exact: true });
  const dialog = page.getByRole("dialog");

  const pick = async (name: string) => {
    await picker.click();
    await page.getByRole("option", { name, exact: true }).click();
  };

  for (const id of ids) {
    const name = "Alex · Member " + id;
    await pick(name);
    await expect(button("Edit weekly rate for " + name)).toBeVisible();
    const candidate = page.getByRole("checkbox", { name: new RegExp(choreTitle) });

    await expect(candidate).toBeEnabled();
    await expect(candidate).not.toBeChecked();
    await candidate.press("Space");
    await expect(candidate).toBeChecked();
    await expect(page.getByText("1 selected · 5.00", { exact: true })).toBeVisible();
    await button("Review selected earnings").press("Enter");
    await expect(dialog).toContainText(name);
    await button("Confirm approval").press("Enter");
    await expect(dialog).toBeHidden();
    await expect(button("Mark paid for " + name)).toBeVisible();
    await expect(page.getByText("5.00 owed", { exact: true })).toBeVisible();
  }

  await button("Mark paid for Alex · Member alex-b").press("Enter");
  const payment = page.getByRole("dialog", { name: "Record payment", exact: true });
  const confirm = payment.getByRole("button", { name: "Confirm paid", exact: true });

  await expect(confirm).toBeVisible();
  await expect(payment).toContainText("Alex · Member alex-b");
  await expect(payment).toContainText("5.00");
  await expect(await request.post(origin + "/api/members", { data: member })).toBeOK();
  await confirm.press("Enter");
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(picker).toHaveText("Alex · Member alex-b");
  await expect(page.getByText("0.00 owed", { exact: true })).toBeVisible();
  await pick("Alex · Member alex-a");
  await expect(button("Mark paid for Alex · Member alex-a")).toBeVisible();
  await expect(page.getByText("5.00 owed", { exact: true })).toBeVisible();
  await page.getByText("Allowance history", { exact: true }).click();

  const correction = page.getByRole("button", {
    name: /^Correct entry Payment for Alex · Member alex-b/,
  });

  await expect(page.getByRole("listitem").filter({ has: correction })).toContainText(
    "Alex · Member alex-b",
  );
  await correction.press("Enter");
  await expect(dialog).toContainText("Alex · Member alex-b");
  const { entries } = history(await (await request.get(origin + "/api/allowance-history")).json());
  expect(
    entries
      .filter((entry) => Predicate.isTagged(entry.source, "Payment"))
      .map((entry) => entry.memberId),
  ).toEqual(["alex-b"]);
});
