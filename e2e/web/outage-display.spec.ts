import { expect, test as base } from "@playwright/test";
import { isolatedHousehold } from "../support/isolated-household.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";

const timeZone = "America/Los_Angeles";

const test = base.extend<{ household: string }>({
  household: ({ page }, use) => isolatedHousehold(page, use, { demoData: true }),
});

test.use({ timezoneId: timeZone, locale: "en-US" });

for (const screen of ["Today", "Calendar", "Tasks", "Meals"] as const) {
  test(`${screen} retains its content and clears the notice when reads recover`, async ({
    page,
    request,
    household,
  }, info) => {
    const familyDinner = await request.get(
      `${household}/api/calendars/demo-family-calendar/events/demo-family-dinner`,
    );

    await expect(familyDinner).toBeOK();

    const {
      value: { event },
    } = await familyDinner.json();

    const date: string = event.start.value.slice(0, 10);
    const evening = Temporal.PlainDate.from(date).toZonedDateTime({ timeZone, plainTime: "18:00" });
    const mark = "Outage dinner plan";

    const writeDinner = await request.put(`${household}/api/dinners/${date}`, {
      data: { version: null, dinner: { kind: "text", text: mark } },
    });

    await expect(writeDinner).toBeOK();

    await keepHouseholdChangesAlive(page);
    await page.clock.setFixedTime(evening.epochMilliseconds);
    const search = new URLSearchParams({ view: "by-person" });

    if (info.project.name.includes("wall")) search.set("density", "wall");

    if (screen === "Meals" || screen === "Calendar") search.set("date", date);

    await page.goto(`${household}/${screen.toLowerCase()}?${search}`);

    const content =
      screen === "Tasks"
        ? page.getByRole("button", { name: "Set the table", exact: true })
        : page.getByText(screen === "Today" || screen === "Meals" ? mark : "Family dinner", {
            exact: true,
          });

    await expect(content.first()).toBeVisible();

    const chore = page.getByRole("checkbox", { name: /^Set the table/ });

    if (screen === "Today") await expect(chore).toBeEnabled();

    const endpoints = {
      Today: ["/api/occurrences", "/api/task-occurrences", `/api/dinners/${date}`],
      Calendar: ["/api/calendars", "/api/occurrences"],
      Tasks: ["/api/task-views", "/api/task-occurrences"],
      Meals: ["/api/dinners", "/api/meals"],
    }[screen];

    const matchesRead = ({ pathname }: URL) => endpoints.includes(pathname);

    await page.route(matchesRead, (route) => route.abort("connectionfailed"));

    const changed = await request.post(`${household}/api/meals`, {
      data: { id: "outage-marker", name: "Kitchen notes", ingredients: [] },
    });

    await expect(changed).toBeOK();

    const notice = page.getByRole("status").filter({ hasText: "Last updated" });
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText("Can’t reach the server. Last updated 6:00 PM.");
    await expect(content.first()).toBeVisible();

    if (screen === "Today") {
      await expect(chore).toBeDisabled();
      await expect(chore.locator(".chore-progress-check")).toHaveCSS("opacity", "0.55");
    }

    await page.unroute(matchesRead);
    await expect(notice).toHaveCount(0, { timeout: 12_000 });

    if (screen === "Today") await expect(chore).toBeEnabled();

    await expect(content.first()).toBeVisible();
  });
}

test("checks the reads on an idle display after a sustained loss of the change stream", async ({
  page,
  household,
}) => {
  await page.addInitScript(() => {
    const fetchResponse = window.fetch.bind(window);
    const feeds = new Set<AbortController>();
    let lost = false;

    window.addEventListener(
      "test-close-household-feed",
      () => {
        lost = true;

        for (const feed of feeds) feed.abort();
      },
      { once: true },
    );

    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);

      if (url.pathname !== "/api/changes") return fetchResponse(input, init);

      if (lost) return Promise.reject(new TypeError("The household feed is closed"));

      const feed = new AbortController();
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      feeds.add(feed);
      signal?.addEventListener("abort", () => feed.abort(), { once: true });

      return fetchResponse(input, { ...init, signal: feed.signal });
    };
  });

  await page.goto(`${household}/today?density=wall`);
  const dinner = page.getByRole("link", { name: /^Tonight .* Meal planner$/ });

  await expect(dinner).toContainText("No dinner planned");
  await page.route(/\/api\/dinners\/[^/?]+$/, (route) => route.abort("connectionfailed"));
  await page.evaluate(() => window.dispatchEvent(new Event("test-close-household-feed")));

  const notice = page.getByRole("status").filter({ hasText: "Last updated" });
  await expect(notice).toHaveCount(0);
  await expect(notice).toContainText("Can’t reach the server.", { timeout: 15_000 });
  await expect(dinner).toContainText("No dinner planned");
});
