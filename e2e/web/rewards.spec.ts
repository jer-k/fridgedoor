import { Member } from "../../packages/domain/src/members.ts";
import { MemberRewards, Reward, RewardReceipt } from "../../packages/domain/src/rewards.ts";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import { TaskRecognition } from "../../packages/domain/src/task-recognition.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

test.use({ locale: "en-US", timezoneId: "Pacific/Honolulu", hasTouch: true });

const member = { id: "ada", name: "Ada Rose", colour: "#27634c" };

const target = { taskId: "plants", occurrenceKey: "once", partOfDay: null, memberId: member.id };

async function earn(request: APIRequestContext, origin: string) {
  await expect(await request.post(`${origin}/api/members`, { data: member })).toBeOK();
  await expect(
    await request.post(`${origin}/api/tasks`, {
      data: {
        id: target.taskId,
        title: "Water the plants",
        assignees: [member.id],
        completion: "each",
        position: 0,
        partsOfDay: [],
        schedule: OnceSchedule.make({}),
      },
    }),
  ).toBeOK();
  await expect(
    await request.put(`${origin}/api/task-completions?timeZone=Pacific%2FHonolulu`, {
      data: { ...target, status: "done" },
    }),
  ).toBeOK();
  const url = `${origin}/api/task-recognition`;

  const [entry] = Schema.decodeUnknownSync(Schema.Array(TaskRecognition))(
    await (await request.get(url)).json(),
  );

  if (entry === undefined) throw new Error("Expected personal completion");
  const { completedAt: _time, starredAt: _star, ...review } = entry;
  await expect(await request.put(url, { data: { ...review, starred: true } })).toBeOK();
}

/** Wait for a phone's sheet to finish sliding up before reading where a button is. */
async function atRest(target: Locator) {
  let last = "";

  await expect
    .poll(async () => {
      const before = last;
      last = JSON.stringify(await target.boundingBox());

      return last === before;
    })
    .toBe(true);
}

test("saves a goal, confirms once and replays a lost reply without spending twice", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await earn(request, origin);
  const zone = "Asia/Tokyo";
  await expect(
    await request.put(origin + "/api/household/time-zone", {
      data: { version: 0, timeZone: zone },
    }),
  ).toBeOK();
  const history = `${origin}/api/reward-redemptions`;
  const writes: Array<string | null> = [];
  await page.route(history, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    writes.push(route.request().postData());

    if (writes.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else await route.continue();
  });

  const connected = page.waitForResponse(
    (response) => response.url() === `${origin}/api/changes` && response.ok(),
  );

  await page.goto(`${origin}/settings`);
  await connected;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Manage rewards").tap();
  await expect(button("Add reward")).toBeEnabled();
  await button("Add reward").press("Enter");
  const title = "Choose a picnic spot beside the river";
  await expect(page.getByLabel("Reward name", { exact: true })).toBeFocused();
  await page.getByLabel("Reward name", { exact: true }).fill(title);
  await page.getByLabel("Star cost", { exact: true }).fill("1");
  await button("Save reward").tap();
  await expect(page.getByRole("heading", { name: "Reward catalog", exact: true })).toBeFocused();
  const goal = page.getByRole("combobox", { name: "Reward goal" });
  await goal.click();
  await page.getByRole("option", { name: `${title} · 1 star`, exact: true }).click();
  await expect(button("Set goal")).toBeEnabled();
  await button("Set goal").press("Enter");
  await expect(button("Clear goal")).toBeEnabled();
  const progressBar = page.getByRole("progressbar", { name: "Reward goal progress" });
  await expect(progressBar).toHaveAttribute("aria-valuetext", "100%");
  await expect(progressBar).not.toContainText("100%");

  const review = button("Review redemption");
  await expect(review).toBeEnabled();
  await review.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Redeem?" });
  await expect(dialog).toContainText(title);
  await expect(dialog).toContainText(member.name);
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  expect(writes).toHaveLength(0);
  await review.tap();
  await expect(dialog).toBeVisible();
  expect(writes).toHaveLength(0);
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await expect(button("Spend stars")).toBeEnabled();
  await button("Spend stars").press("Enter");
  await expect(button("Retry redemption")).toBeEnabled();
  await expect(page.getByText("Reward redeemed", { exact: true })).toHaveCount(0);
  expect(await (await request.get(history)).json()).toHaveLength(1);
  const retry = button("Retry redemption");
  const box = await retry.boundingBox();

  if (!box) throw new Error("Missing retry");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(dialog.getByText(/Press Retry redemption again/)).toBeVisible();
  expect(writes).toHaveLength(1);
  await button("Retry later").press("Enter");
  await expect(button("Resume redemption")).toBeVisible();
  await expect(review).toBeDisabled();
  await button("Manage rewards").press("Enter");
  await page.reload();
  await button("Resume redemption").press("Enter");
  await expect(retry).toBeEnabled();
  await page.clock.fastForward(680);
  await retry.tap();
  await expect(page.getByText("Reward redeemed", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Reward redeemed" })).toBeFocused();
  await expect(page.locator(".rewards-celebration span")).toHaveCSS("animation-name", "none");
  expect(writes).toHaveLength(2);
  expect(writes[0]).toBeTruthy();
  expect(writes[1]).toBe(writes[0]);
  expect(await (await request.get(history)).json()).toHaveLength(1);
  await button("Done").press("Enter");

  if (await button("Manage rewards").isVisible()) await button("Manage rewards").press("Enter");

  await expect(progressBar).toContainText("1 star to go");

  const [receipt] = Schema.decodeUnknownSync(Schema.Array(RewardReceipt))(
    await (await request.get(history)).json(),
  );

  if (!receipt) throw new Error("Missing receipt");
  const time = page.getByRole("list", { name: "Redemption history" }).locator("time");
  await expect(time).toHaveAttribute("datetime", receipt.redeemedAt);
  await expect(time).toHaveText(
    await page.evaluate(
      ({ zone, instant }) =>
        new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(instant)),
      { zone, instant: receipt.redeemedAt },
    ),
  );
  expect(await (await request.get(`${origin}/api/member-rewards/ada`)).json()).toMatchObject({
    balance: { earned: 1, spent: 1, available: 0, shortfall: 0 },
  });

  await page.clock.resume();
  await page.goto(`${origin}/today`);
  await button("Customize Today").press("Enter");
  const editor = page.getByRole("dialog", { name: "Today layout" });
  await editor.getByRole("checkbox", { name: "Show Rewards progress" }).check();
  const saveLayout = editor.getByRole("button", { name: "Save layout" });
  await expect(saveLayout).toBeEnabled();
  await saveLayout.press("Enter");
  await expect(editor.getByText("Layout saved for this display.")).toBeVisible();
  await editor.getByRole("button", { name: "Close", exact: true }).press("Enter");

  const today = page.getByRole("region", { name: "Rewards progress" });
  await expect(today).toContainText("Choose a person");
  await page.getByRole("radio", { name: member.name }).press("Space");
  await expect(today).toContainText(member.name);
  await expect(today).toContainText(title);
  await expect(
    today.getByRole("progressbar", { name: "Stars toward your reward goal" }),
  ).toHaveAttribute("aria-valuenow", "0");
  await expect(today.getByRole("button", { name: "Show rewards" })).toHaveCount(0);

  await page.goto(`${origin}/tasks?view=by-time-of-day`);
  await page.getByRole("tab", { name: "My routine" }).press("Enter");
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  const person = routine.getByRole("button", { name: member.name, exact: true });
  await expect(person).toBeEnabled();
  await person.press("Enter");
  const progress = routine.getByRole("region", { name: "Rewards progress" });
  await expect(progress).toContainText(title);
  await expect(progress).toContainText("0 stars available");
  await expect(
    progress.getByRole("progressbar", { name: "Stars toward your reward goal" }),
  ).toHaveAttribute("aria-valuenow", "0");
});

test("keeps Mark done in place while the open rewards panel refreshes", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await earn(request, origin);
  const step = "Pack lunch";
  await expect(
    await request.post(`${origin}/api/tasks`, {
      data: {
        id: "lunch",
        title: step,
        assignees: [member.id],
        completion: "each",
        position: 1,
        partsOfDay: [],
        schedule: OnceSchedule.make({}),
      },
    }),
  ).toBeOK();

  const rewards = [
    { id: "picnic", name: "Choose a picnic spot beside the river", starCost: 2 },
    { id: "campout", name: "Camp out in the backyard", starCost: 4 },
    { id: "film", name: "Pick a film for movie night", starCost: 3 },
  ];

  for (const reward of rewards)
    await expect(await request.post(`${origin}/api/rewards`, { data: reward })).toBeOK();

  await page.setViewportSize({ width: 960, height: 960 });

  const connected = page.waitForResponse(
    (response) => response.url() === `${origin}/api/changes` && response.ok(),
  );

  await page.goto(`${origin}/tasks?view=by-time-of-day`);
  await connected;
  await page.getByRole("tab", { name: "My routine" }).press("Enter");
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  const person = routine.getByRole("button", { name: member.name, exact: true });
  await expect(person).toBeEnabled();
  await person.press("Enter");
  const mark = routine.getByRole("button", { name: `Mark done: ${step}` });
  const progress = routine.getByRole("region", { name: "Rewards progress" });
  await progress.getByRole("button", { name: "Show rewards" }).press("Enter");
  const balance = progress.getByText("1 star available", { exact: true });
  const price = progress.getByText("2 stars", { exact: true });
  await expect(balance).toBeVisible();
  await expect(price).toBeVisible();
  await expect(mark).toBeEnabled();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = await mark.boundingBox();
  expect(before).not.toBeNull();

  const release = Promise.withResolvers<void>();

  for (const path of ["/api/rewards", `/api/member-rewards/${member.id}`])
    await page.route(origin + path, async (route) => {
      await release.promise;
      await route.continue();
    });

  try {
    await expect(
      await request.post(`${origin}/api/lists`, { data: { id: "camp", name: "Camping" } }),
    ).toBeOK();
    await expect(progress.getByText("Checking your stars…")).toBeVisible();
    await expect(progress.getByText("Loading rewards…")).toBeVisible();
    await expect(balance).toBeHidden();
    await expect(price).toBeHidden();
    await expect(progress.getByRole("button", { name: "Hide rewards" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(await mark.boundingBox()).toEqual(before);
  } finally {
    release.resolve();
  }

  await expect(balance).toBeVisible();
  await expect(price).toBeVisible();
});

test("returns focus inside the short routine panel when both rewards reads recover", async ({
  page,
  request,
  emptyHousehold,
}) => checkRewardFocus(page, request, emptyHousehold, false));

test("keeps the catalog button in view when a tall goal arrives after the catalog", async ({
  page,
  request,
  emptyHousehold,
}) => checkRewardFocus(page, request, emptyHousehold, true));

async function checkRewardFocus(
  page: Page,
  request: APIRequestContext,
  origin: string,
  delayed: boolean,
) {
  await earn(request, origin);
  const account = `${origin}/api/member-rewards/${member.id}`;
  const catalog = `${origin}/api/rewards`;

  const goal = {
    id: "picnic",
    name: delayed
      ? "Choose a picnic spot beside the river and a family movie for everyone to watch together"
      : "Choose a picnic spot beside the river",
    starCost: 2,
  };

  const created = await request.post(catalog, { data: goal });
  await expect(created).toBeOK();
  const reward = Schema.decodeUnknownSync(Reward)(await created.json());

  const { goalVersion } = Schema.decodeUnknownSync(MemberRewards)(
    await (await request.get(account)).json(),
  );

  await expect(
    await request.put(`${account}/goal`, {
      data: { goalVersion, reward: { id: reward.id, version: reward.version } },
    }),
  ).toBeOK();
  await page.setViewportSize({ width: 320, height: 500 });
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  const progress = routine.getByRole("region", { name: "Rewards progress" });
  const heading = progress.getByRole("heading", { name: "Rewards progress" });
  const hide = progress.getByRole("button", { name: "Hide rewards" });
  const show = progress.getByRole("button", { name: "Show rewards" });

  const expectOneLine = async (target: Locator) => {
    await expect
      .poll(() =>
        target.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);

          return (
            range.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)
          );
        }),
      )
      .toBeLessThanOrEqual(1.1);
  };

  const expectInView = async (target: Locator) => {
    await expect(target).toBeFocused();
    await expect
      .poll(() =>
        target.evaluate((element) => {
          const viewport = document.documentElement;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);

          return (
            element.matches(":focus-visible") &&
            ring > 0 &&
            rect.top - ring >= 0 &&
            rect.bottom + ring <= viewport.clientHeight &&
            rect.left - ring >= 0 &&
            rect.right + ring <= viewport.clientWidth &&
            [rect.top + 1, rect.bottom - 1].every((y) =>
              element.contains(document.elementFromPoint(rect.left + rect.width / 2, y)),
            )
          );
        }),
      )
      .toBe(true);
  };

  let fail = true;
  let accountGate = Promise.withResolvers<void>();

  for (const endpoint of [account, catalog])
    await page.route(endpoint, async (route) => {
      if (fail) return route.abort();

      if (delayed && endpoint === account) await accountGate.promise;
      await route.continue();
    });

  const retries = delayed ? ["catalog", "move-on", "scroll-away"] : ["account", "catalog"];

  for (const retryPath of retries) {
    const name = retryPath === "account" ? "Refresh rewards" : "Retry rewards catalog";
    fail = true;
    accountGate = Promise.withResolvers<void>();

    const connected = page.waitForResponse(
      (response) => response.url() === `${origin}/api/changes` && response.ok(),
    );

    await page.goto(`${origin}/tasks?view=by-time-of-day&density=wall`);
    await connected;
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "24px";
    });
    await page.getByRole("tab", { name: "My routine" }).tap();
    await routine.getByRole("button", { name: member.name, exact: true }).tap();
    await expectOneLine(show);
    await show.tap();
    await expect(progress.getByRole("alert")).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expectOneLine(hide);
    const retry = progress.getByRole("button", { name });
    await expect(retry).toBeEnabled();
    await retry.focus();
    await retry.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await failReadsUntilNextClick(page, `/api/member-rewards/${member.id}`, "/api/rewards");
    fail = false;
    let scrolled: number | undefined;

    try {
      await retry.press("Enter");

      if (delayed) {
        await expect(progress.getByRole("list")).toContainText(goal.name);
        await expectInView(hide);

        if (retryPath === "move-on") await heading.focus();

        if (retryPath === "scroll-away") {
          scrolled = await page.evaluate(() => {
            window.scrollBy(0, -innerHeight);

            return window.scrollY;
          });
          await expect(hide).not.toBeInViewport();
        }
      }
    } finally {
      accountGate.resolve();
    }

    await expect(progress.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    await expect(progress.getByRole("list")).toContainText(goal.name);

    if (name === "Refresh rewards") {
      await expectInView(heading);
      expect(
        await heading.evaluate(
          (element) =>
            element.getBoundingClientRect().height /
            parseFloat(getComputedStyle(element).lineHeight),
        ),
      ).toBeLessThanOrEqual(2.01);
      await page.keyboard.press("Tab");
    }

    if (scrolled !== undefined) {
      await expect(hide).toBeFocused();
      await expect(hide).not.toBeInViewport();
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    } else if (retryPath === "move-on") await expectInView(heading);
    else await expectInView(hide);
  }
}

test("requires a fresh confirmation after a second tap and a change during a disabled press", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await earn(request, origin);
  await expect(
    await request.post(`${origin}/api/rewards`, {
      data: { id: "picnic", name: "Picnic", starCost: 1 },
    }),
  ).toBeOK();
  const history = `${origin}/api/reward-redemptions`;
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url() === history) writes.push(r.postData() ?? "");
  });
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(`${origin}/settings`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Manage rewards").press("Enter");
  const review = button("Review redemption");
  const spend = button("Spend stars");
  await expect(review).toBeEnabled();
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await review.tap();
  await page.clock.runFor(300);
  await expect(spend).toBeInViewport({ ratio: 1 });
  await atRest(spend);
  await spend.tap();
  await expect(page.getByText(/press .*again/i)).toBeVisible();
  await page.clock.fastForward(650);
  expect(writes).toHaveLength(0);

  for (const input of ["Space", "pointer", "Enter"]) {
    const release = Promise.withResolvers<void>();
    await page.route(
      `${origin}/api/rewards`,
      async (route) => {
        await release.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await spend.focus();
    await expect(
      await request.post(`${origin}/api/lists`, { data: { id: input.toLowerCase(), name: input } }),
    ).toBeOK();

    try {
      await expect(spend).toBeDisabled();

      if (input !== "pointer") await page.keyboard.down(input);
      else {
        await spend.hover();
        await page.mouse.down();
      }
    } finally {
      release.resolve();
    }

    await expect(spend).toBeEnabled();

    if (input !== "pointer") {
      await page.keyboard.down(input);
      await page.keyboard.up(input);
    } else await page.mouse.up();
    await expect(spend).toBeVisible();
    expect(writes).toHaveLength(0);
  }

  expect(await (await request.get(history)).json()).toEqual([]);
  await page.route(history, async (route) => {
    if (route.request().method() === "POST") return route.abort();

    return route.continue();
  });
  await spend.tap();
  const retry = button("Retry redemption");
  await expect(retry).toBeEnabled();
  await expect(page.getByRole("dialog")).toContainText("Retrying will spend the stars");
  expect(writes).toHaveLength(1);
  expect(await (await request.get(history)).json()).toEqual([]);
  await page.unroute(history);
  await retry.press("Enter");
  await expect(page.getByText("Reward redeemed", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toBeTruthy();
  expect(writes[1]).toBe(writes[0]);
  expect(await (await request.get(history)).json()).toHaveLength(1);
});

test("ignores a second tap on the wall where Spend stars covers Review redemption", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await earn(request, origin);
  await expect(
    await request.post(`${origin}/api/rewards`, {
      data: { id: "picnic", name: "Picnic", starCost: 1 },
    }),
  ).toBeOK();
  const history = `${origin}/api/reward-redemptions`;
  let writes = 0;
  await page.route(history, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    writes++;

    return route.abort();
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${origin}/settings?density=wall`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Manage rewards").press("Enter");
  const review = button("Review redemption");
  const spend = button("Spend stars");
  await expect(review).toBeEnabled();
  await review.tap();
  await expect(spend).toBeEnabled();
  await atRest(spend);
  const target = (await spend.boundingBox())!;
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await page.addStyleTag({ content: "body { padding-block: 100vh; }" });

  const point = await review.evaluate((element, { x, y, width, height }) => {
    const middle = y + height / 2;
    const box = element.getBoundingClientRect();
    window.scrollBy({ top: box.top + box.height / 2 - middle, behavior: "instant" });

    return { x: Math.min(x + width / 2, box.right - 5), y: middle };
  }, target);

  const atPoint = (control: Locator) =>
    expect
      .poll(() =>
        control.evaluate(
          (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
          point,
        ),
      )
      .toBe(true);

  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await atPoint(review);
  await page.touchscreen.tap(point.x, point.y);
  await page.clock.runFor(300);
  await expect(spend).toBeEnabled();
  await atRest(spend);
  await atPoint(spend);
  const reviewing = (await spend.boundingBox())!;
  const cancel = (await button("Cancel").boundingBox())!;
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.getByText("Press Spend stars again to confirm.")).toBeVisible();
  expect(writes).toBe(0);
  await atRest(spend);
  expect((await spend.boundingBox())!.y).toBe(reviewing.y);

  await page.clock.runFor(650);
  await spend.tap();
  await expect(button("Retry redemption")).toBeEnabled();
  expect(writes).toBe(1);
  expect((await button("Retry redemption").boundingBox())!.y).toBe(reviewing.y);
  expect((await button("Retry later").boundingBox())!.y).toBe(cancel.y);
});

test("keeps a reviewed price pinned across a peer edit and refuses a recreated membership", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await earn(request, origin);
  const catalog = origin + "/api/rewards";
  const reward = { id: "park", name: "Picnic", starCost: 1 };
  await expect(await request.post(catalog, { data: reward })).toBeOK();
  const url = origin + "/api/reward-redemptions";
  let attempts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url() === url) attempts++;
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(origin + "/settings?density=wall");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "24px";
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Manage rewards").press("Enter");
  const review = button("Review redemption");
  const spend = button("Spend stars");
  const dialog = page.getByRole("dialog", { name: "Redeem?" });
  await expect(review).toBeEnabled();
  await review.press("Enter");
  await expect(spend).toBeEnabled();

  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  await expect(dialog).toHaveAccessibleDescription("Ada Rose · Picnic · 1 star");
  await expect(dialog.getByText(member.name, { exact: true })).toBeInViewport({ ratio: 1 });

  for (const label of [review, spend]) {
    const brokenWords = await label.evaluate((element) => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = document.createRange();

      return Array.from((text.textContent ?? "").matchAll(/\S+/gu)).flatMap((word) => {
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);

        return range.getClientRects().length > 1 ? [word[0]] : [];
      });
    });

    expect(brokenWords).toEqual([]);
  }

  await expect(spend).toHaveCSS("min-height", "56px");

  const price = async (starCost: number) => {
    const [entry] = Schema.decodeUnknownSync(Schema.Array(Reward))(
      await (await request.get(catalog)).json(),
    );

    if (!entry) throw new Error("Missing reward");
    await expect(
      await request.put(catalog + "/park", {
        data: { name: entry.name, version: entry.version, starCost },
      }),
    ).toBeOK();
  };

  await price(2);
  await expect(dialog).toContainText("balance or reward changed");
  await expect(dialog).toContainText("Picnic · 1 star");
  await expect(spend).toBeDisabled();
  await spend.focus();
  await page.keyboard.press("Enter");
  await button("Cancel").press("Enter");
  await price(1);
  await expect(review).toBeEnabled();
  await review.press("Enter");
  await expect(spend).toBeEnabled();
  const memberUrl = origin + "/api/members/" + member.id;
  const { version } = Schema.decodeUnknownSync(Member)(await (await request.get(memberUrl)).json());
  await expect(await request.delete(memberUrl, { params: { version } })).toBeOK();
  await expect(await request.post(origin + "/api/members", { data: member })).toBeOK();
  await expect(spend).toBeDisabled();
  await expect(dialog).toContainText(/(changed|check the latest)/);
  await button("Cancel").press("Enter");
  await expect(review).toBeDisabled();
  expect(attempts).toBe(0);
  expect(await (await request.get(url)).json()).toEqual([]);
});
