import { expect, type Locator, type Page } from "@playwright/test";
import { isolatedHousehold, test } from "../support/isolated-household.ts";

const reads = {
  "administrator access": "/api/admin/access",
  "member list": "/api/members",
  "household time zone": "/api/household/time-zone",
};

async function addMembers(page: Page, origin: string) {
  for (const name of ["Ada", "Grace", "Linus"]) {
    const member = { id: name.toLowerCase(), name, colour: "#27634c" };
    await expect(await page.request.post(`${origin}/api/members`, { data: member })).toBeOK();
  }
}

/** Keep one read unanswered until `release` is called. */
async function hold(page: Page, origin: string, path: string) {
  const gate = Promise.withResolvers<void>();

  await page.route(`${origin}${path}`, async (route) => {
    await gate.promise;
    await route.continue();
  });

  return {
    async release() {
      const response = page.waitForResponse(`${origin}${path}`);
      gate.resolve();
      await response;
    },
  };
}

const reviewStars = (page: Page) => page.getByRole("button", { name: "Review stars" });

const showHousehold = (page: Page) => page.getByRole("button", { name: "Show household settings" });

const loading = (page: Page) => page.getByRole("status").filter({ hasText: "Loading settings" });

/**
 * Keep the page's 2 second card read limit from running out, for a test about reads that
 * answer within it. However slow the machine is, the cards are then drawn only once every
 * read they wait for has answered.
 */
async function holdReadLimit(page: Page) {
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);

    Object.assign(window, {
      setTimeout: (run: TimerHandler, delay?: number, ...rest: unknown[]) =>
        delay === 2000 ? 0 : later(run, delay, ...rest),
    });
  });
}

/** Wait until both household cards hold their data, drawn or not, and a frame has passed. */
async function householdCardsLoaded(page: Page) {
  await expect(page.getByRole("button", { name: "Edit Ada", includeHidden: true })).toBeAttached();
  await expect(
    page.getByRole("combobox", { name: "Time zone", includeHidden: true }),
  ).toBeEnabled();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

async function place(element: Locator) {
  await element.scrollIntoViewIfNeeded();
  let box: Awaited<ReturnType<Locator["boundingBox"]>> = null;
  await expect.poll(async () => (box = await element.boundingBox())).not.toBeNull();

  return box!;
}

/** Record every place the element is drawn, one sample per frame. */
async function watch(element: Locator) {
  const handle = await element.evaluateHandle((node) => {
    const seen = { frames: 0, places: new Set<string>() };

    const sample = () => {
      const { x, y } = node.getBoundingClientRect();
      seen.frames += 1;
      seen.places.add(`${x},${y}`);
      requestAnimationFrame(sample);
    };

    sample();

    return seen;
  });

  const frames = () => handle.evaluate((seen) => seen.frames);

  return {
    /** Sample 30 more frames, then expect the element never to have moved. */
    async expectStill() {
      const until = (await frames()) + 30;
      await expect.poll(frames).toBeGreaterThan(until);
      expect(await handle.evaluate((seen) => [...seen.places])).toHaveLength(1);
    },
  };
}

/** Tap where the button was when the finger started moving. */
async function tapWhereItWas(page: Page, box: Awaited<ReturnType<typeof place>>) {
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole("dialog", { name: "Household stars" })).toBeVisible();
}

test("keeps Review stars still when the reads above it land during a tap", async ({
  page,
  emptyHousehold: origin,
}) => {
  await addMembers(page, origin);

  const answered = Object.values(reads).map((path) => page.waitForResponse(`${origin}${path}`));

  for (const path of Object.values(reads)) {
    await page.route(`${origin}${path}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
  }

  await page.goto(`${origin}/settings`);
  const box = await place(reviewStars(page));
  await Promise.all(answered);
  await householdCardsLoaded(page);

  await tapWhereItWas(page, box);
  await expect(page.getByRole("button", { name: "Edit Ada" })).toBeVisible();
  await expect(showHousehold(page)).toHaveCount(0);
});

test("keeps what is open below when a late answer arrives", async ({
  page,
  emptyHousehold: origin,
}) => {
  await addMembers(page, origin);
  const read = await hold(page, origin, reads["administrator access"]);

  await page.goto(`${origin}/settings`);
  await reviewStars(page).tap();
  const dialog = page.getByRole("dialog", { name: "Household stars" });
  await expect(dialog).toBeVisible();

  await read.release();
  await householdCardsLoaded(page);
  await expect(dialog).toBeVisible();
});

for (const [name, path] of Object.entries(reads)) {
  test(`keeps Review stars still when the ${name} answers after the 2 second limit`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    await addMembers(page, origin);
    const read = await hold(page, origin, path);

    await page.goto(`${origin}/settings`);
    await expect(loading(page)).toHaveCount(1);
    const box = await place(reviewStars(page));
    expect(await page.evaluate(() => performance.now())).toBeGreaterThan(2000);
    await expect(loading(page)).toHaveCount(0);
    await expect(page.getByText("Household settings didn’t all load in time.")).toBeVisible();
    await expect(page.getByText("Administration is off.")).toHaveCount(
      name === "administrator access" ? 0 : 1,
    );
    const link = page.getByRole("link", { name: "Open household administration" });
    const still = await Promise.all([watch(reviewStars(page)), watch(link)]);

    await read.release();
    await householdCardsLoaded(page);

    for (const element of still) await element.expectStill();
    await expect(page.getByRole("button", { name: "Edit Ada" })).toBeHidden();
    await tapWhereItWas(page, box);
    await page.getByRole("button", { name: "Close" }).tap();

    await showHousehold(page).tap();
    await expect(page.getByRole("heading", { name: "Administration" })).toBeFocused();
    await expect(page.getByRole("button", { name: "Edit Ada" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Time zone" })).toBeVisible();
    await expect(showHousehold(page)).toHaveCount(0);
  });
}

for (const [name, path] of Object.entries(reads)) {
  test(`shows the rest of Settings when the ${name} fails, and stays still when it recovers`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    await addMembers(page, origin);
    await page.route(`${origin}${path}`, (route) => route.abort());

    await page.goto(`${origin}/settings`);
    await expect(showHousehold(page)).toBeVisible();
    const box = await place(reviewStars(page));

    const recovered = page.waitForResponse(`${origin}${path}`, { timeout: 15_000 });
    const still = await watch(reviewStars(page));
    await page.unroute(`${origin}${path}`);
    await recovered;
    await householdCardsLoaded(page);

    await still.expectStill();
    await tapWhereItWas(page, box);
  });
}

test("draws the cards as soon as the reads answer, and at once when they are cached", async ({
  page,
  emptyHousehold: origin,
}) => {
  await addMembers(page, origin);
  const held = await Promise.all(Object.values(reads).map((path) => hold(page, origin, path)));

  await page.goto(`${origin}/settings`);
  await expect(loading(page)).toHaveCount(1);
  await expect(reviewStars(page)).toBeHidden();
  await Promise.all(held.map((read) => read.release()));
  await expect(reviewStars(page)).toBeVisible({ timeout: 1000 });
  await expect(page.getByRole("button", { name: "Edit Ada" })).toBeVisible();
  await expect(showHousehold(page)).toHaveCount(0);

  await page.getByRole("link", { name: "Lists", exact: true }).tap();
  await expect(reviewStars(page)).toHaveCount(0);

  for (const path of Object.values(reads)) await hold(page, origin, path);

  await page.evaluate(() => {
    const sample = () => {
      const placeholder = document.querySelector(".settings-loading-cards");

      if (placeholder?.checkVisibility({ visibilityProperty: true })) {
        document.body.dataset["placeholderSeen"] = "true";
      }

      requestAnimationFrame(sample);
    };

    sample();
  });
  await page.getByRole("link", { name: "Settings", exact: true }).tap();
  await expect(reviewStars(page)).toBeVisible({ timeout: 1000 });
  await expect(page.getByRole("button", { name: "Edit Ada" })).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-placeholder-seen");
});

/** Record where "Review stars" is in every frame it is drawn in, from the first one. */
async function recordReviewStars(page: Page) {
  await page.addInitScript(() => {
    const places: number[] = [];
    Object.assign(window, { reviewStarsPlaces: places });

    const sample = () => {
      const button = [...document.querySelectorAll("button")].find(
        (element) => element.getAttribute("aria-label") === "Review stars",
      );

      if (button?.checkVisibility()) {
        places.push(Math.round(button.getBoundingClientRect().top + scrollY));
      }

      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });

  return () => page.evaluate<number[]>("window.reviewStarsPlaces");
}

for (const last of [undefined, ...Object.keys(reads)] as const) {
  const order = last === undefined ? "all reads answer together" : `the ${last} answers last`;

  test(`never moves Review stars on a slow device when ${order}`, async ({
    page,
    browserName,
    emptyHousehold: origin,
  }) => {
    test.skip(browserName !== "chromium", "Requires CPU throttling over CDP");
    test.slow();
    await addMembers(page, origin);
    const places = await recordReviewStars(page);
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 6 });

    const held = await Promise.all(
      Object.entries(reads).map(async ([name, path]) =>
        name === last ? await hold(page, origin, path) : undefined,
      ),
    );

    await page.goto(`${origin}/settings`);

    if (last !== undefined) {
      await expect(loading(page)).toHaveCount(1, { timeout: 20_000 });
      await Promise.all(held.map((read) => read?.release()));
    }

    await expect(reviewStars(page)).toBeVisible({ timeout: 20_000 });
    await householdCardsLoaded(page);
    const until = (await places()).length + 30;
    await expect.poll(async () => (await places()).length).toBeGreaterThan(until);

    expect([...new Set(await places())]).toHaveLength(1);
  });
}

const displayCards = [
  {
    card: "Display",
    read: /\/api\/displays\/[^/]+$/u,
    text: "Loading display preferences…",
  },
  {
    card: "Appearance",
    read: /\/api\/displays\/[^/]+\/appearance$/u,
    text: "Loading appearance…",
  },
  {
    card: "Dim clock",
    read: /\/api\/displays\/[^/]+\/night-schedule$/u,
    text: "Loading night schedule…",
  },
  {
    card: "Photo screensaver",
    read: /\/api\/displays\/[^/]+\/screensaver$/u,
    text: "Loading screensaver settings…",
  },
  {
    card: "Countdowns",
    read: /\/api\/countdowns$/u,
    text: "Loading countdowns…",
    added: "Add countdown",
  },
  ...[320, 390, 1920].map((width) => ({
    card: "Reminders",
    read: /\/api\/displays\/[^/]+\/reminders\/settings$/u,
    text: "Loading reminders…",
    width,
  })),
];

for (const displayCard of displayCards) {
  const { card, read, text } = displayCard;
  const width = "width" in displayCard ? displayCard.width : undefined;
  const at = width === undefined ? "" : ` at ${width}px`;

  test(`keeps the ${card} card's height when its own read answers last${at}`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    const gate = Promise.withResolvers<void>();

    await page.route(read, async (route) => {
      await gate.promise;
      await route.continue();
    });

    if (width !== undefined) await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/settings`);
    const region = page.getByRole("region", { name: card });

    const added = "added" in displayCard ? displayCard.added : undefined;

    const control =
      added === undefined
        ? region
            .getByRole("switch")
            .or(region.getByRole("radio"))
            .or(region.getByRole("checkbox"))
            .last()
        : region.getByRole("button", { name: added });

    await expect(region.getByRole("status").filter({ hasText: text })).toHaveCount(1);

    if (added === undefined) await expect(control).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    const height = () => region.evaluate((node) => node.getBoundingClientRect().height);
    const loadingHeight = await height();

    gate.resolve();
    await expect(control).toBeEnabled();
    await expect(region.getByText(text)).toHaveCount(0);
    expect(await height()).toBe(loadingHeight);
  });
}

for (const width of [320, 390, 1920]) {
  test(`keeps the Display pairing card's height when its own read answers last at ${width}px`, async ({
    page,
  }) => {
    await isolatedHousehold(
      page,
      async (origin) => {
        const gate = Promise.withResolvers<void>();
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${origin}/settings`);
        const region = page.getByRole("region", { name: "Display pairing" });
        const start = region.getByRole("button", { name: "Get pairing code" });
        await expect(start).toBeEnabled();
        await page.route("**/api/display-pairing/start", (route) => route.abort());
        await start.click();
        await expect(region.getByRole("button", { name: "Check pairing status" })).toBeEnabled();
        await page.route("**/api/display-pairing/status", async (route) => {
          await gate.promise;
          await route.fulfill({
            json: { state: "linked", linkId: crypto.randomUUID(), name: "Kitchen" },
          });
        });
        await page.reload();
        const checking = region.getByRole("status").filter({ hasText: "Checking pairing…" });

        await expect(checking).toHaveCount(1);
        await expect(start).toBeDisabled();
        await page.evaluate(() => document.fonts.ready);
        const height = () => region.evaluate((node) => node.getBoundingClientRect().height);
        const loadingHeight = await height();

        gate.resolve();
        await expect(region.getByRole("button", { name: "Unlink this display" })).toBeEnabled();
        await expect(checking).toHaveCount(0);
        expect(await height()).toBe(loadingHeight);
      },
      { adminDemo: true },
    );
  });
}

const displayId = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const reminderSettings = `/api/displays/${displayId}/reminders/settings`;

async function useDisplay(page: Page) {
  await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), displayId);
}

/** Record the height of the Reminders card in every frame it is drawn in, from the first one. */
async function recordReminderHeights(page: Page) {
  await page.addInitScript(() => {
    const heights: number[] = [];
    Object.assign(window, { reminderHeights: heights });

    const sample = () => {
      const card = document.querySelector(".reminder-settings");

      if (card?.checkVisibility()) heights.push(card.getBoundingClientRect().height);

      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });

  return () => page.evaluate<number[]>("window.reminderHeights");
}

const savedReminders = {
  "quiet hours on": { eventLeadMinutes: 15, quietHours: { start: "22:00", end: "07:00" } },
  "event alerts off": { eventLeadMinutes: null, quietHours: null },
};

for (const [name, saved] of Object.entries(savedReminders)) {
  test(`draws the Reminders card at its final height with ${name}, when its read answers last`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    await useDisplay(page);
    const data = { version: 0, enabled: true, departures: true, chores: true, ...saved };
    await expect(await page.request.put(`${origin}${reminderSettings}`, { data })).toBeOK();
    const heights = await recordReminderHeights(page);

    await page.route(`${origin}${reminderSettings}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });

    await page.goto(`${origin}/settings`);
    await expect(page.getByRole("checkbox", { name: "Enable reminders" })).toBeEnabled();
    const until = (await heights()).length + 30;
    await expect.poll(async () => (await heights()).length).toBeGreaterThan(until);

    expect([...new Set(await heights())]).toHaveLength(1);
  });
}

for (const outcome of ["answers after the 2 second limit", "fails"]) {
  test(`draws the household cards as usual when the reminder read ${outcome}`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    await addMembers(page, origin);
    await useDisplay(page);
    const gate = Promise.withResolvers<void>();

    await page.route(`${origin}${reminderSettings}`, async (route) => {
      if (outcome === "fails") return route.abort();

      await gate.promise;
      await route.continue();
    });

    await page.goto(`${origin}/settings`);
    await expect(reviewStars(page)).toBeVisible({ timeout: 4000 });

    if (outcome !== "fails") {
      expect(await page.evaluate(() => performance.now())).toBeGreaterThan(2000);
    }

    await expect(loading(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit Ada" })).toBeVisible();
    await expect(showHousehold(page)).toHaveCount(0);
    await expect(page.getByText("Household settings didn’t all load in time.")).toHaveCount(0);
    gate.resolve();
  });
}

const weatherSettings = "/api/weather/settings";

const weatherOn = {
  version: 1,
  unit: "celsius",
  location: { latitudeTenths: 100, longitudeTenths: 200 },
  canConfigure: true,
};

const feed = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };

const longOwner = {
  id: "ada",
  name: "Bartholomew Maximilian Featherstonehaugh",
  colour: "#27634c",
};

const syncedCalendar = (id: string, name: string) => ({
  value: { id, name, colour: "#27634c", timeZone: "America/Argentina/Buenos_Aires" },
  source: "ics",
  ownerId: longOwner.id,
  version: "1",
  sync: {
    enabled: true,
    pollIntervalSeconds: 600,
    lastSyncAt: "2026-12-10T20:00:00Z",
    lastError: null,
    nextAttemptAt: null,
  },
});

const calendarReads = {
  calendars: {
    path: "/api/calendars",
    json: [
      syncedCalendar("school", "School timetable"),
      syncedCalendar("club", "Wednesday and Saturday rowing club fixtures"),
    ],
  },
  "ICS feeds": { path: "/api/ics-feed-aliases", json: [feed] },
  "member list": { path: "/api/members", json: [{ ...longOwner, version: "1" }] },
};

const calendarReadNames = ["calendars", "ICS feeds", "member list"] as const;

/** What the hidden Calendars card holds once each of its reads has been drawn. */
const drawnByCalendarRead = (page: Page) => {
  const card = page.getByRole("region", { name: "Calendars", includeHidden: true });

  return {
    calendars: card.getByText("School timetable", { exact: true }),
    "ICS feeds": card.getByRole("button", { name: "Add ICS subscription", includeHidden: true }),
    "member list": card.getByText(longOwner.name).first(),
  };
};

const twoFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

/** Answer the Calendars card's reads, all but `held`, which waits for `release`. */
async function answerCalendarReads(page: Page, origin: string, held?: keyof typeof calendarReads) {
  const gate = Promise.withResolvers<void>();

  for (const [name, { path, json }] of Object.entries(calendarReads)) {
    await page.route(`${origin}${path}`, async (route) => {
      if (name === held) await gate.promise;
      await route.fulfill({ json });
    });
  }

  return () => gate.resolve();
}

/** Record where the Reminders card is in every frame it is drawn in, from the first one. */
async function recordReminderPlaces(page: Page) {
  await page.addInitScript(() => {
    const places: number[] = [];
    Object.assign(window, { reminderPlaces: places });

    const sample = () => {
      const card = document.querySelector(".reminder-settings");

      if (card?.checkVisibility()) places.push(card.getBoundingClientRect().top + scrollY);

      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });

  return () => page.evaluate<number[]>("window.reminderPlaces");
}

test("both weather inputs share one hint and keep separate names", async ({
  page,
  emptyHousehold: origin,
}) => {
  await page.route(`${origin}${weatherSettings}`, (route) => route.fulfill({ json: weatherOn }));
  await page.goto(`${origin}/settings`);
  const weather = page.getByRole("region", { name: "Weather" });
  const latitude = weather.getByRole("textbox", { name: "Latitude" });
  const longitude = weather.getByRole("textbox", { name: "Longitude" });
  const hint = weather.getByText(/^Use decimal degrees/);
  await expect(hint).toHaveCount(1);
  const id = await hint.getAttribute("id");

  if (!id) throw new Error("Expected a shared hint ID");

  for (const input of [latitude, longitude]) {
    await expect(input).toHaveAttribute("aria-describedby", id);
    await expect(input).toHaveAccessibleDescription(/^Use decimal degrees/);
  }

  await latitude.fill("0");
  await latitude.press("Tab");
  await expect(longitude).toBeFocused();
  await longitude.fill("-14.3");
  await expect(latitude).toHaveValue("0");
});

test("groups shared settings separately from choices on this display", async ({
  page,
  emptyHousehold: origin,
}) => {
  await page.route(`${origin}${weatherSettings}`, (route) => route.fulfill({ json: weatherOn }));
  await page.goto(`${origin}/settings?density=wall`);

  const household = page.getByRole("region", { name: "Shared", exact: true });
  const display = page.getByRole("region", { name: "This device", exact: true });
  const administration = household.getByRole("heading", { name: "Administration" });
  const members = household.getByRole("heading", { name: "Members", exact: true });

  await expect(
    household.getByRole("link", { name: "Open household administration" }),
  ).toBeVisible();
  await expect(household.getByRole("region", { name: "Weather" })).toBeVisible();
  await expect(members).toBeVisible();
  await expect(administration).toHaveCSS(
    "font-size",
    await members.evaluate((node) => getComputedStyle(node).fontSize),
  );

  for (const name of ["Display", "Appearance", "Dim clock", "Reminders"]) {
    await expect(display.getByRole("region", { name, exact: true })).toBeVisible();
  }

  await expect(display.getByRole("region", { name: "Weather" })).toHaveCount(0);
});

test("never moves the Reminders card when the Weather card's read answers last", async ({
  page,
  emptyHousehold: origin,
}) => {
  await holdReadLimit(page);
  const places = await recordReminderPlaces(page);
  await answerCalendarReads(page, origin);
  const drawn = drawnByCalendarRead(page);
  const gate = Promise.withResolvers<void>();

  await page.route(`${origin}${weatherSettings}`, async (route) => {
    await gate.promise;
    await route.fulfill({ json: weatherOn });
  });

  await page.goto(`${origin}/settings`);

  for (const read of Object.values(drawn)) await expect(read).toBeAttached();
  await expect(
    page.getByRole("checkbox", { name: "Enable reminders", includeHidden: true }),
  ).toBeEnabled();
  await twoFrames(page);
  gate.resolve();
  await expect(page.getByRole("region", { name: "Weather" })).toBeVisible();
  const until = (await places()).length + 30;
  await expect.poll(async () => (await places()).length).toBeGreaterThan(until);

  expect([...new Set(await places())]).toHaveLength(1);
});

for (const outcome of ["answers after the 2 second limit", "fails"]) {
  test(`draws the lower cards when the weather read ${outcome}`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    const gate = Promise.withResolvers<void>();

    await page.route(`${origin}${weatherSettings}`, async (route) => {
      if (outcome === "fails") return route.abort();

      await gate.promise;
      await route.fulfill({ json: weatherOn });
    });

    await page.goto(`${origin}/settings`);
    await expect(page.getByRole("combobox", { name: "Time zone" })).toBeVisible();
    await expect(reviewStars(page)).toBeVisible({ timeout: 4000 });
    const drawnAfter = await page.evaluate(() => performance.now());
    const alert = page.getByText("Couldn’t load weather settings.");

    if (outcome === "fails") await expect(alert).toBeVisible();
    else expect(drawnAfter).toBeGreaterThan(2000);

    await expect(loading(page)).toHaveCount(0);
    await expect(showHousehold(page)).toHaveCount(0);
    gate.resolve();
  });
}

test("asks for no forecast when the installation has no weather", async ({
  page,
  emptyHousehold: origin,
}) => {
  const requests: string[] = [];

  page.on("request", (request) => {
    const { pathname } = new URL(request.url());

    if (pathname.startsWith("/api/weather")) requests.push(pathname);
  });

  await page.goto(`${origin}/settings`);
  await expect(reviewStars(page)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Enable reminders" })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Weather" })).toHaveCount(0);
  expect([...new Set(requests)]).toEqual([weatherSettings]);
});

test("shows the lower cards with the household cards when display storage is unavailable", async ({
  page,
  emptyHousehold: origin,
}) => {
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;

    Storage.prototype.getItem = function (key) {
      if (key === "fridgedoor.display-id") throw new DOMException("Blocked", "SecurityError");

      return read.call(this, key);
    };
  });

  await page.addInitScript(() => {
    const seen = { together: 0, waiting: 0 };
    Object.assign(window, { householdFrames: seen });

    const sample = () => {
      if (document.querySelector(".household-time-zone-form")?.checkVisibility()) {
        if (document.querySelector(".settings-loading-cards") === null) seen.together += 1;
        else seen.waiting += 1;
      }

      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });

  const frames = () =>
    page.evaluate<{ together: number; waiting: number }>("window.householdFrames");

  await holdReadLimit(page);
  await page.route(`${origin}${weatherSettings}`, (route) => route.fulfill({ json: weatherOn }));
  const release = await answerCalendarReads(page, origin, "member list");
  const drawn = drawnByCalendarRead(page);

  await page.goto(`${origin}/settings`);
  await expect(page.getByRole("region", { name: "Weather", includeHidden: true })).toBeAttached();
  await expect(drawn.calendars).toBeAttached();
  await expect(drawn["ICS feeds"]).toBeAttached();
  release();
  await expect(reviewStars(page)).toBeVisible();
  await expect.poll(async () => (await frames()).together).toBeGreaterThan(0);
  expect((await frames()).waiting).toBe(0);
  await expect(page.getByText("Display storage is unavailable.").first()).toBeAttached();
});

for (const width of [320, 390, 1920]) {
  test(`keeps the Household time zone card's height when its own read answers last at ${width}px`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    const read = await hold(page, origin, reads["household time zone"]);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/settings`);
    await showHousehold(page).click();
    const region = page.getByRole("region", { name: "Household time zone" });
    const zone = region.getByRole("combobox", { name: "Time zone" });

    await expect(
      region.getByRole("status").filter({ hasText: "Loading household time zone…" }),
    ).toHaveCount(1);
    await expect(zone).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    const height = () => region.evaluate((node) => node.getBoundingClientRect().height);
    const loadingHeight = await height();

    await read.release();
    await expect(zone).toBeEnabled();
    await expect.poll(height).toBe(loadingHeight);
  });
}

/** Record where the Countdowns card, below Calendars, is in every frame it is drawn in. */
async function recordCountdownPlaces(page: Page) {
  await page.addInitScript(() => {
    const places: number[] = [];
    Object.assign(window, { countdownPlaces: places });

    const sample = () => {
      const card = document.querySelector('section[aria-label="Countdowns"]');

      if (card?.checkVisibility()) places.push(card.getBoundingClientRect().top + scrollY);

      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });

  return () => page.evaluate<number[]>("window.countdownPlaces");
}

/**
 * The installation is protected, since only there do the lower cards draw
 * without the household cards having waited for the member list.
 */
const calendarReadWidths = [320, 390, 1920];

for (const width of calendarReadWidths) {
  for (const last of calendarReadNames) {
    test(`never moves the card below Calendars when the ${last} answer last at ${width}px`, async ({
      page,
      emptyHousehold: origin,
    }) => {
      await holdReadLimit(page);
      const places = await recordCountdownPlaces(page);
      await page.setViewportSize({ width, height: 900 });
      await page.route(`${origin}/api/admin/access`, (route) =>
        route.fulfill({ json: { mode: "protected" } }),
      );
      await page.route(`${origin}${weatherSettings}`, (route) =>
        route.fulfill({ json: weatherOn }),
      );
      const release = await answerCalendarReads(page, origin, last);
      const drawn = drawnByCalendarRead(page);

      await page.goto(`${origin}/settings`);
      await expect(
        page.getByRole("region", { name: "Weather", includeHidden: true }),
      ).toBeAttached();
      await expect(
        page.getByRole("button", { name: "Add countdown", includeHidden: true }),
      ).toBeAttached();

      if (last !== "calendars") await expect(drawn.calendars).toBeAttached();

      if (last !== "ICS feeds") await expect(drawn["ICS feeds"]).toBeAttached();
      await twoFrames(page);
      release();
      await expect(page.getByRole("region", { name: "Countdowns" })).toBeVisible();

      for (const read of Object.values(drawn)) await expect(read).toBeVisible();
      const until = (await places()).length + 30;
      await expect.poll(async () => (await places()).length).toBeGreaterThan(until);

      expect([...new Set(await places())]).toHaveLength(1);
    });
  }

  test(`keeps the Calendars card's height when the household time zone answers last at ${width}px`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await answerCalendarReads(page, origin);
    const read = await hold(page, origin, reads["household time zone"]);

    await page.goto(`${origin}/settings`);
    const region = page.getByRole("region", { name: "Calendars" });
    const add = region.getByRole("button", { name: "Add calendar" });
    await expect(region).toBeVisible();
    await expect(add).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    const height = () => region.evaluate((node) => node.getBoundingClientRect().height);
    const loadingHeight = await height();

    await read.release();
    await expect(add).toBeEnabled();
    await expect(region.locator("time").first()).toBeVisible();
    await twoFrames(page);
    expect(await height()).toBe(loadingHeight);
  });
}

for (const outcome of ["never answers", "fails"]) {
  test(`draws the lower cards when the calendar read ${outcome}`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    const gate = Promise.withResolvers<void>();

    await page.route(`${origin}/api/calendars`, async (route) => {
      if (outcome === "fails") return route.abort();

      await gate.promise;
      await route.continue();
    });

    await page.goto(`${origin}/settings`);
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(reviewStars(page)).toBeVisible();
    const drawnAfter = await page.evaluate(() => performance.now());
    const calendars = page.getByRole("region", { name: "Calendars" });

    if (outcome === "fails") {
      await expect(calendars.getByRole("alert")).toContainText("Couldn’t load calendars.");
    } else {
      await expect(calendars.getByText("Loading calendars…")).toBeVisible();
      expect(drawnAfter).toBeGreaterThan(2000);
    }

    await expect(loading(page)).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Time zone" })).toBeVisible();
    await expect(showHousehold(page)).toHaveCount(0);
    gate.resolve();
  });
}

test("waits once, not twice, when a household read and the calendar read never answer", async ({
  page,
  emptyHousehold: origin,
}) => {
  const zone = await hold(page, origin, reads["household time zone"]);
  const gate = Promise.withResolvers<void>();

  await page.route(`${origin}/api/calendars`, async (route) => {
    await gate.promise;
    await route.continue();
  });

  await page.goto(`${origin}/settings`);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await expect(showHousehold(page)).toBeVisible();
  expect(await reviewStars(page).count()).toBe(1);
  expect(await page.evaluate(() => performance.now())).toBeGreaterThan(2000);
  await expect(loading(page)).toHaveCount(0);
  gate.resolve();
  await zone.release();
});
