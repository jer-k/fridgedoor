import { expect, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import {
  KitchenTimerList,
  KitchenTimerSnapshot,
} from "../../packages/domain/src/kitchen-timers.ts";
import { contrast } from "../support/contrast.ts";
import { test } from "../support/isolated-household.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";

const readTimers = Schema.decodeUnknownSync(KitchenTimerList);

const readTimer = Schema.decodeUnknownSync(KitchenTimerSnapshot);

const summaryRow = (page: Page) => page.getByRole("list", { name: "Timer summary" });

const opener = (page: Page) => page.getByRole("button", { name: "Kitchen timers", exact: true });

const manager = (page: Page) => page.getByRole("dialog", { name: "Kitchen timers" });

const remainingSeconds = async (timer: Locator) =>
  (await timer.innerText()).split(":").reduce((total, part) => total * 60 + Number(part), 0);

test.describe("dim clock timers", () => {
  test.use({ timezoneId: "UTC" });

  for (const path of ["today", "calendar"] as const) {
    test(`shows expiry and peer changes on a dimmed ${path} display`, async ({
      context,
      page,
      request,
      emptyHousehold,
    }) => {
      const now = Date.parse("2026-12-12T06:10:00Z");
      const id = "20000000-0000-4000-a000-000000000001";
      const url = `${emptyHousehold}/${path}?density=wall`;
      const timers = `${emptyHousehold}/api/kitchen-timers`;
      const wake = page.getByRole("button", { name: "Wake display" });
      const finished = page.getByText("1 timer finished", { exact: true });

      const schedule = await request.put(`${emptyHousehold}/api/displays/${id}/night-schedule`, {
        data: { version: 0, enabled: true, start: "05:00", end: "08:00" },
      });

      await expect(schedule).toBeOK();

      const running = await request.post(timers, {
        data: { id: "bread", name: "Bread", durationMs: 600_000 },
      });

      await expect(running).toBeOK();
      const { timer: bread } = readTimer(await running.json());

      await page.clock.install({ time: now });
      await page.clock.pauseAt(now + 1000);
      await keepHouseholdChangesAlive(page);
      await page.addInitScript((displayId) => {
        localStorage.setItem("fridgedoor.display-id", displayId);
        document.addEventListener(
          "readystatechange",
          () => {
            const browser: Window = window;
            const scheduleTimeout = browser.setTimeout.bind(browser);
            let idleDeadlines = 0;

            browser.setTimeout = (callback, delay, ...args) => {
              const timer = scheduleTimeout(callback, delay, ...args);

              if (delay !== undefined && delay >= 119_000 && delay <= 120_000)
                document.documentElement.dataset["e2eIdleDeadlines"] = String(++idleDeadlines);

              return timer;
            };
          },
          { once: true },
        );
      }, id);

      const waitForIdle = (count: number) =>
        expect(page.locator("html")).toHaveAttribute("data-e2e-idle-deadlines", String(count));

      const reads = (hasTimer: (snapshot: ReturnType<typeof readTimers>) => boolean) =>
        page.waitForResponse(async (response) =>
          response.url() === timers && response.request().method() === "GET" && response.ok()
            ? hasTimer(readTimers(await response.json()))
            : false,
        );

      await page.goto(url);

      if (path === "today") await expect(summaryRow(page)).toContainText("Bread");
      await waitForIdle(1);
      await page.clock.runFor(119_000);
      await expect(wake).toBeHidden();

      const dimmedRead =
        path === "calendar"
          ? reads(({ timers }) => timers.some(({ id }) => id === bread.id))
          : null;

      await page.clock.runFor(2000);
      await expect(wake).toBeFocused();
      await dimmedRead;
      await expect(finished).toHaveCount(0);
      await page.clock.resume();

      const breadRemoved = reads(({ timers }) => timers.length === 0);
      await expect(
        await request.post(`${timers}/${bread.id}/cancel`, { data: { version: bread.version } }),
      ).toBeOK();
      await breadRemoved;

      const observedRequests: string[] = [];
      page.on("request", (request) => {
        if (request.url().startsWith(timers)) observedRequests.push(request.method());
      });

      const shortRead = reads(({ timers }) =>
        timers.some(({ id, state }) => id === "tea" && state === "running"),
      );

      const started = await request.post(timers, {
        data: { id: "tea", name: "Tea", durationMs: 4000 },
      });

      await expect(started).toBeOK();
      const { timer: tea } = readTimer(await started.json());
      await shortRead;
      const calls = observedRequests.length;
      await expect(finished).toBeVisible({ timeout: 8000 });
      expect(observedRequests).toHaveLength(calls);
      await expect(finished).toBeInViewport({ ratio: 1 });
      await expect(wake).toBeFocused();
      await expect(page.locator(".wall-night-clock").getByRole("status")).toHaveCount(0);
      await expect(page).toHaveURL(url);

      const dimContrast = await contrast(finished, ".wall-night-clock");
      expect(dimContrast.lightInk).toBe(true);
      expect(dimContrast.ratio).toBeGreaterThanOrEqual(4.5);
      await page.emulateMedia({ colorScheme: "dark" });
      expect(await contrast(finished, ".wall-night-clock")).toEqual(dimContrast);

      await context.setOffline(true);
      await expect(finished).toBeVisible();
      const reconnected = reads(({ timers }) => timers.some(({ id }) => id === tea.id));
      await context.setOffline(false);
      await reconnected;
      await expect(finished).toBeVisible();
      await expect(wake).toBeFocused();

      if (path === "today") {
        await page.keyboard.press("Tab");
        await expect(wake).toBeHidden();
        const summary = summaryRow(page).getByText("1 finished", { exact: true });

        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme });
          await expect(summary).toBeVisible();
          await expect(opener(page)).toHaveAccessibleDescription("1 finished");
          expect((await contrast(summary, ".app")).ratio).toBeGreaterThanOrEqual(4.5);
        }

        await waitForIdle(2);
        await page.clock.runFor(121_000);
        await expect(finished).toBeVisible();
        await expect(wake).toBeFocused();

        await page.setViewportSize({ width: 568, height: 320 });
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";

          return document.fonts.ready.then(() => undefined);
        });

        const label = wake.getByText("Wake display");

        const ringTop = await label.evaluate((node) => {
          const style = getComputedStyle(node);

          return (
            node.getBoundingClientRect().top -
            parseFloat(style.outlineWidth) -
            parseFloat(style.outlineOffset)
          );
        });

        const countBottom = await finished.evaluate((node) => node.getBoundingClientRect().bottom);

        await expect(page.getByRole("timer", { name: /Local time/u })).toBeInViewport({ ratio: 1 });
        await expect(finished).toBeInViewport({ ratio: 1 });
        await expect(label).toBeInViewport({ ratio: 1 });
        expect(countBottom).toBeLessThan(ringTop);
      }

      await expect(
        await request.post(`${timers}/${tea.id}/dismiss`, { data: { version: tea.version } }),
      ).toBeOK();
      await expect(finished).toHaveCount(0);
      await expect(wake).toBeFocused();

      if (path === "calendar") {
        const second = await request.post(timers, {
          data: { id: "toast", name: "Toast", durationMs: 1 },
        });

        await expect(second).toBeOK();
        const { timer: toast } = readTimer(await second.json());
        await expect(finished).toBeVisible();
        const captured = Promise.withResolvers<void>();
        const deliver = Promise.withResolvers<void>();
        const delivered = Promise.withResolvers<void>();
        await page.route(
          timers,
          async (route) => {
            const response = await route.fetch();
            const snapshot = readTimers(await response.json());
            expect(snapshot.timers.map(({ id }) => id)).toEqual(["oven", "toast"]);
            captured.resolve();
            await deliver.promise;
            await route.fulfill({ response });
            delivered.resolve();
          },
          { times: 1 },
        );

        try {
          await expect(
            await request.post(timers, {
              data: { id: "oven", name: "Oven", durationMs: 600_000 },
            }),
          ).toBeOK();
          await captured.promise;
          await page.keyboard.press("Tab");
          await expect(wake).toBeHidden();
          await waitForIdle(2);
          await expect(
            await request.post(`${timers}/${toast.id}/dismiss`, {
              data: { version: toast.version },
            }),
          ).toBeOK();
          deliver.resolve();
          await delivered.promise;
        } finally {
          deliver.resolve();
        }

        const held = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        await page.route(timers, async (route) => {
          held.resolve();
          await release.promise;
          await route.continue();
        });

        try {
          await page.clock.runFor(121_000);
          await expect(wake).toBeFocused();
          await held.promise;
          expect(await finished.count()).toBe(0);
          const refreshed = reads(({ timers }) => timers.length === 1 && timers[0]?.id === "oven");
          release.resolve();
          await refreshed;
          await expect(finished).toHaveCount(0);
        } finally {
          release.resolve();
        }
      }

      await wake.tap();
      await expect(wake).toBeHidden();
      await expect(
        page.getByRole("heading", { name: path === "today" ? "Today" : "Calendar", level: 1 }),
      ).toBeVisible();
      await expect(page).toHaveURL(url);

      if (path === "today") await expect(summaryRow(page)).not.toContainText("1 finished");
    });
  }
});

test("names finished timers on focus and opens from the visible counts", async ({
  page,
  request,
  emptyHousehold,
}, info) => {
  const start = async (name: string, durationMs: number) =>
    expect(
      await request.post(`${emptyHousehold}/api/kitchen-timers`, {
        data: { id: name.toLowerCase(), name, durationMs },
      }),
    ).toBeOK();

  await start("Tea", 1000);
  await page.goto(
    `${emptyHousehold}/today${info.project.name.includes("wall") ? "?density=wall" : ""}`,
  );

  for (const counts of ["1 finished", "1 running · 1 finished · Soup"]) {
    if (counts !== "1 finished") await start("Soup", 600_000);

    const trigger = opener(page);
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleDescription(counts);
    const detail = summaryRow(page).getByText(counts, { exact: true });
    await detail.scrollIntoViewIfNeeded();

    const point = await detail.evaluate((element) => {
      const text = element.firstChild;

      if (text === null) throw new Error("Missing timer summary");

      const index = element.textContent.indexOf("finished");
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + "finished".length);
      const { x, y, width, height } = range.getBoundingClientRect();

      return { x: x + width / 2, y: y + height / 2 };
    });

    await page.touchscreen.tap(point.x, point.y);
    const timers = manager(page);
    await expect(timers.getByRole("heading", { name: "Kitchen timers" })).toBeFocused();
    await expect(timers.getByRole("button", { name: "Dismiss Tea" })).toBeEnabled();
    await timers.getByRole("button", { name: "Close" }).tap();
    await expect(trigger).toBeFocused();
  }
});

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
    await expect(summaryRow(page)).toContainText("No timers");
    await opener(page).tap();
    const timers = manager(page);
    await expect(timers).toBeVisible();

    const posted = (display: Page, endpoint: string) =>
      display.waitForResponse(
        (response) => response.url() === endpoint && response.request().method() === "POST",
      );

    const startTimer = async () => {
      const started = posted(page, timerUrl);
      await timers.getByRole("button", { name: "Start timer" }).tap();
      const response = await started;
      expect(response.ok()).toBe(true);

      return readTimer(await response.json()).timer;
    };

    await timers.getByRole("textbox", { name: "Timer name" }).fill("Pasta");
    await timers.getByRole("textbox", { name: "Minutes" }).fill("2");
    const pastaTimer = await startTimer();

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
    await timers.getByRole("textbox", { name: "Minutes" }).fill("0");
    await timers.getByRole("textbox", { name: "Seconds" }).fill("3");

    const teaTimer = await startTimer();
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

    const dismissed = posted(peer, `${timerUrl}/${teaTimer.id}/dismiss`);
    await peerTimers.getByRole("button", { name: "Dismiss Tea" }).press("Enter");
    expect((await dismissed).status()).toBe(204);
    await expect(timers.getByRole("button", { name: "Dismiss Tea" })).toHaveCount(0);
    await expect(peerTimers.getByRole("button", { name: "Dismiss Tea" })).toHaveCount(0);
    await expect(peerTimers.getByRole("status")).toHaveText("1 running");

    const cancel = peerTimers.getByRole("button", { name: "Cancel Pasta", exact: true });
    await expect(cancel).toBeEnabled();
    const cancelled = posted(peer, `${timerUrl}/${pastaTimer.id}/cancel`);
    await cancel.press("Enter");
    expect((await cancelled).status()).toBe(204);
    await expect(pasta).toHaveCount(0);
    await expect(peerPasta).toHaveCount(0);
    await peer.keyboard.press("Escape");
    await expect(opener(peer)).toBeFocused();
    await expect(summaryRow(peer)).toContainText("No timers");
    await opener(peer).tap();
    await expect(manager(peer).getByRole("textbox", { name: "Timer name" })).toHaveValue(
      "Keep my draft",
    );
    expect(await peer.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await peerContext.close();
  }
});

test("refetches after a cancel reaches the server at expiry and waits for an explicit dismiss", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = `${emptyHousehold}/api/kitchen-timers`;
  await page.goto(`${emptyHousehold}/today`);
  await opener(page).press("Enter");
  const timers = manager(page);

  const response = await request.post(url, {
    data: { id: "tea", name: "Tea", durationMs: 4000 },
  });

  await expect(response).toBeOK();
  const { timer } = readTimer(await response.json());
  const endpoint = `${url}/${timer.id}`;
  const writes: string[] = [];

  page.on("request", (request) => {
    if (request.url().startsWith(endpoint) && request.method() === "POST")
      writes.push(request.url());
  });

  await page.route(`${endpoint}/cancel`, async (route) => {
    await expect
      .poll(async () => readTimer(await (await request.get(endpoint)).json()).timer.state)
      .toBe("expired");
    await route.continue();
  });

  const cancel = page.waitForResponse((response) => response.url() === `${endpoint}/cancel`);

  const refetch = page.waitForResponse(async (response) =>
    response.url() === url && response.request().method() === "GET" && response.ok()
      ? readTimers(await response.json()).timers.some(({ state }) => state === "expired")
      : false,
  );

  const cancelTea = timers.getByRole("button", { name: "Cancel Tea" });
  await expect(async () => {
    if (writes.length === 0) await cancelTea.press("Enter");
    expect(writes).toEqual([`${endpoint}/cancel`]);
  }).toPass({ intervals: [250] });
  expect((await cancel).status()).toBe(409);
  await refetch;
  await expect(timers.getByRole("alert")).toContainText("The timer changed");
  expect(writes).toEqual([`${endpoint}/cancel`]);

  const dismissTea = timers.getByRole("button", { name: "Dismiss Tea" });
  await expect(dismissTea).toBeEnabled();
  await dismissTea.press("Enter");
  await expect(timers.getByRole("status")).toHaveText("No timers");
  expect(writes).toEqual([`${endpoint}/cancel`, `${endpoint}/dismiss`]);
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

test("checks the typed duration on the page and steps it with the buttons", async ({
  page,
  emptyHousehold,
}) => {
  const url = `${emptyHousehold}/api/kitchen-timers`;
  const starts: unknown[] = [];
  page.on("request", (request) => {
    if (request.url() === url && request.method() === "POST") starts.push(request.postDataJSON());
  });
  await page.goto(`${emptyHousehold}/today`);
  await opener(page).press("Enter");
  const timers = manager(page);
  const minutes = timers.getByRole("textbox", { name: "Minutes" });
  const seconds = timers.getByRole("textbox", { name: "Seconds" });
  const start = timers.getByRole("button", { name: "Start timer" });
  const secondsError = timers.getByText("Enter 0 to 59 seconds.");
  const durationError = timers.getByText("Enter a name and a duration");

  await timers.getByRole("textbox", { name: "Timer name" }).fill("Eggs");
  await minutes.fill("0");
  await seconds.fill("90");
  await start.click();
  await expect(secondsError).toBeVisible();
  await expect(seconds).toHaveAttribute("aria-invalid", "true");
  await expect(seconds).toHaveValue("90");
  await expect(durationError).toHaveCount(0);
  await seconds.press("Enter");
  await expect(secondsError).toBeVisible();
  await minutes.fill("1");
  await expect(secondsError).toBeVisible();
  await seconds.fill("9");
  await expect(secondsError).toHaveCount(0);

  await minutes.fill("");
  await seconds.fill("");
  await start.click();
  await expect(durationError).toBeVisible();
  await minutes.fill("1441");
  await start.click();
  await expect(durationError).toBeVisible();
  await expect(secondsError).toHaveCount(0);
  expect(starts).toEqual([]);

  await minutes.fill("");
  await seconds.fill("30");
  await start.click();
  await expect(timers.getByRole("button", { name: "Cancel Eggs" })).toBeVisible();
  await expect(minutes).toHaveValue("5");
  await timers.getByRole("textbox", { name: "Timer name" }).fill("Rice");

  const fewerMinutes = timers.getByRole("button", { name: "Decrease Minutes" });
  const moreSeconds = timers.getByRole("button", { name: "Increase Seconds" });
  await fewerMinutes.click();
  await expect(minutes).toHaveValue("4");
  await timers.getByRole("button", { name: "Increase Minutes" }).click();
  await timers.getByRole("button", { name: "Increase Minutes" }).click();
  await expect(minutes).toHaveValue("6");
  await moreSeconds.click();
  await expect(seconds).toHaveValue("1");
  await timers.getByRole("button", { name: "Decrease Seconds" }).click();
  await expect(seconds).toHaveValue("0");
  await expect(timers.getByRole("button", { name: "Decrease Seconds" })).toBeDisabled();
  await moreSeconds.click();
  await start.click();
  await expect(timers.getByRole("button", { name: "Cancel Rice" })).toBeVisible();
  expect(starts).toMatchObject([
    { name: "Eggs", durationMs: 30_000 },
    { name: "Rice", durationMs: 361_000 },
  ]);
});
