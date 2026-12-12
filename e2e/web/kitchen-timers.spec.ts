import { expect, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import { KitchenTimerList } from "../../packages/domain/src/kitchen-timers.ts";
import { test } from "../support/isolated-household.ts";

const readTimers = Schema.decodeUnknownSync(KitchenTimerList);

const opener = (page: Page) => page.getByRole("button", { name: "Kitchen timers", exact: true });

const manager = (page: Page) => page.getByRole("dialog", { name: "Kitchen timers" });

const remainingSeconds = async (timer: Locator) =>
  (await timer.innerText()).split(":").reduce((total, part) => total * 60 + Number(part), 0);

test("keeps skewed displays in sync after reconnect and leaves finished timers visible", async ({
  browser,
  page,
  emptyHousehold,
}) => {
  const url = `${emptyHousehold}/today?density=wall`;
  const timerUrl = `${emptyHousehold}/api/kitchen-timers`;

  const peerContext = await browser.newContext({
    hasTouch: true,
    viewport: { width: 320, height: 700 },
  });

  try {
    const peer = await peerContext.newPage();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.clock.setFixedTime(new Date("2027-02-03T10:00:00Z"));
    await peer.clock.setFixedTime(new Date("2024-09-09T04:00:00Z"));
    await Promise.all([page.goto(url), peer.goto(url)]);
    await expect(opener(page)).toContainText("No timers");
    await opener(page).tap();
    const timers = manager(page);
    await expect(timers).toBeVisible();
    await timers.getByRole("textbox", { name: "Timer name" }).fill("Pasta");
    await timers.getByRole("spinbutton", { name: "Minutes" }).fill("2");
    await timers.getByRole("button", { name: "Start timer" }).tap();

    await opener(peer).press("Enter");
    const peerTimers = manager(peer);
    const pasta = timers.getByRole("timer", { name: "Pasta" });
    const peerPasta = peerTimers.getByRole("timer", { name: "Pasta" });
    await expect(pasta).toBeVisible();
    await expect(peerPasta).toBeVisible();
    await expect
      .poll(async () =>
        Math.abs((await remainingSeconds(pasta)) - (await remainingSeconds(peerPasta))),
      )
      .toBeLessThanOrEqual(1);
    expect(await remainingSeconds(peerPasta)).toBeGreaterThan(110);

    await timers.getByRole("button", { name: "Pause Pasta" }).tap();
    await expect(peerTimers.getByRole("button", { name: "Resume Pasta" })).toBeEnabled();
    const paused = await peerPasta.innerText();
    await peerContext.setOffline(true);
    await expect(peerTimers.getByText(/^Offline/u)).toBeVisible();
    await peerTimers.getByRole("textbox", { name: "Timer name" }).fill("Keep my draft");

    await timers.getByRole("button", { name: "Resume Pasta" }).tap();
    await expect(timers.getByRole("button", { name: "Pause Pasta" })).toBeEnabled();
    await timers.getByRole("textbox", { name: "Timer name" }).fill("Tea");
    await timers.getByRole("spinbutton", { name: "Minutes" }).fill("0");
    await timers.getByRole("spinbutton", { name: "Seconds" }).fill("3");

    const teaStarted = page.waitForResponse(
      (response) => response.url() === timerUrl && response.request().method() === "POST",
    );

    await timers.getByRole("button", { name: "Start timer" }).tap();
    expect((await teaStarted).ok()).toBe(true);
    await expect(timers.getByRole("button", { name: "Cancel Tea" })).toBeVisible();
    await expect(peerPasta).toHaveText(paused);
    await expect(peerTimers.getByRole("button", { name: "Cancel Tea" })).toHaveCount(0);
    await expect(timers.getByRole("button", { name: "Dismiss Tea" })).toBeEnabled();

    await peerContext.setOffline(false);
    await expect(peerTimers.getByRole("button", { name: "Pause Pasta" })).toBeEnabled();
    await expect(peerTimers.getByRole("button", { name: "Dismiss Tea" })).toBeEnabled();
    await expect(peerTimers.getByRole("status")).toHaveText("1 running · 1 finished");
    await expect(peerTimers.getByRole("textbox", { name: "Timer name" })).toHaveValue(
      "Keep my draft",
    );
    await expect
      .poll(async () =>
        Math.abs((await remainingSeconds(pasta)) - (await remainingSeconds(peerPasta))),
      )
      .toBeLessThanOrEqual(1);

    await peerTimers.getByRole("button", { name: "Dismiss Tea" }).press("Enter");
    await expect(timers.getByRole("button", { name: "Dismiss Tea" })).toHaveCount(0);
    await peerTimers.getByRole("button", { name: "Cancel Pasta" }).press("Enter");
    await expect(pasta).toHaveCount(0);
    await peer.keyboard.press("Escape");
    await expect(opener(peer)).toBeFocused();
    await expect(opener(peer)).toContainText("No timers");
    await opener(peer).tap();
    await expect(manager(peer).getByRole("textbox", { name: "Timer name" })).toHaveValue(
      "Keep my draft",
    );
    expect(await peer.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await peerContext.close();
  }
});

test("retries lost start and action replies and refreshes a version conflict without losing a draft", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = `${emptyHousehold}/api/kitchen-timers`;
  const starts: Array<string | null> = [];
  await page.route(url, async (route) => {
    if (route.request().method() !== "POST") return route.continue();

    starts.push(route.request().postData());

    if (starts.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.goto(`${emptyHousehold}/today`);
  await opener(page).press("Enter");
  const timers = manager(page);
  const name = timers.getByRole("textbox", { name: "Timer name" });
  const retry = timers.getByRole("button", { name: "Retry timer change" });

  await name.fill("Bread");
  await name.press("Enter");
  await expect(timers.getByRole("alert")).toHaveText(/Couldn’t confirm/u);
  await expect(name).toHaveValue("Bread");

  const first = await request.get(url);
  await expect(first).toBeOK();
  const [bread] = readTimers(await first.json()).timers;

  if (bread === undefined) throw new Error("Expected the first start to commit");

  await retry.press("Enter");
  await expect(timers.getByRole("button", { name: "Cancel Bread" })).toBeEnabled();
  await expect(name).toHaveValue("");
  expect(starts).toEqual([starts[0], starts[0]]);

  await name.fill("Later timer");
  await page.route(`${url}/${bread.id}/cancel`, async (route) => {
    const data = route.request().postDataJSON();
    await expect(await request.post(`${url}/${bread.id}/pause`, { data })).toBeOK();
    await route.continue();
  });

  await timers.getByRole("button", { name: "Cancel Bread" }).press("Enter");
  await expect(timers.getByRole("alert")).toHaveText(/timer changed/u);
  await expect(name).toHaveValue("Later timer");
  await expect(timers.getByRole("button", { name: "Resume Bread" })).toBeEnabled();

  const resumes: Array<string | null> = [];
  await page.route(`${url}/${bread.id}/resume`, async (route) => {
    resumes.push(route.request().postData());

    if (resumes.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await timers.getByRole("button", { name: "Resume Bread" }).press("Enter");
  await expect(timers.getByRole("alert")).toHaveText(/Couldn’t confirm/u);
  await retry.press("Enter");
  await expect(timers.getByRole("button", { name: "Pause Bread" })).toBeEnabled();
  await expect(name).toHaveValue("Later timer");
  expect(resumes).toEqual([resumes[0], resumes[0]]);

  const last = await request.get(url);
  await expect(last).toBeOK();
  expect(readTimers(await last.json()).timers).toMatchObject([{ id: bread.id, state: "running" }]);
});
