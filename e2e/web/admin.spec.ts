import { AdminRequired } from "../../packages/domain/src/admin.ts";
import { expect, test as base } from "../support/browser-test.ts";
import { pickTimeZone } from "../support/pick-time-zone.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { isolatedHousehold } from "../support/isolated-household.ts";

const test = base.extend<{ adminHousehold: string }>({
  adminHousehold: ({ page }, use) => isolatedHousehold(page, use, { adminDemo: true }),
});

test("edits the public demo with deliberate writes and reviews a competing name", async ({
  page,
  request,
  adminHousehold,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const writes: string[] = [];
  const reads: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;

    if (req.method() === "GET") {
      if (path.startsWith("/api/admin")) reads.push(path);
    } else if (
      path === "/api/admin" ||
      path.startsWith("/api/members") ||
      path === "/api/household/time-zone"
    ) {
      writes.push(
        `${req.method()} ${path.split("/").slice(0, 3).join("/")} ${req.headers()["x-fridgedoor-admin"]}`,
      );
    }
  });

  await page.goto(`${adminHousehold}/settings`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(button("Add member")).toBeVisible();
  await expect(button("Save time zone")).toBeVisible();
  expect(reads).toEqual(["/api/admin/access"]);
  await page.getByRole("link", { name: "Open household administration" }).click();
  await expect(page.getByRole("heading", { name: "Household administration" })).toBeVisible();
  await expect(page.getByText(/Open public demo/)).toBeVisible();

  const name = page.getByRole("textbox", { name: "Household name" });
  await name.fill("  Sample household  ");
  await name.press("Enter");
  await expect(page.getByText("Household name saved.")).toBeVisible();
  await expect(name).toHaveValue("Sample household");
  await expect(name).toBeFocused();
  await name.fill("My draft");

  const peer = await request.put(`${adminHousehold}/api/admin`, {
    headers: { "X-Fridgedoor-Admin": "1" },
    data: { name: "Z".repeat(100), version: 1 },
  });

  await expect(peer).toBeOK();
  await button("Save name").click();
  await expect(page.getByText(/household name changed on another device/)).toBeVisible();
  await button("Refresh access").press("Enter");
  await expect(button("Refresh access")).toBeFocused();
  await expect(page.getByText(/Current name: Z/)).toBeVisible();
  await expect(button("Save name")).toBeDisabled();
  await expect(name).toHaveValue("My draft");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await button("Keep my draft").press("Enter");
  await expect(button("Save name")).toBeFocused();
  await button("Save name").click();
  await expect(page.getByText("Household name saved.")).toBeVisible();

  const member = page.getByRole("textbox", { name: "Name", exact: true });
  await button("Add member").click();
  await member.fill("Sample member");
  await button("Save member").click();
  await button("Edit Sample member").click();
  await member.fill("Edited member");
  await button("Save member").click();
  await button("Edit Edited member").click();
  await button("Remove member").click();
  await button("Confirm removal").click();
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();

  await pickTimeZone(page.getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
  await button("Save time zone").click();
  await expect(page.getByText("Household time zone saved.")).toBeVisible();
  expect(writes).toEqual([
    "PUT /api/admin 1",
    "PUT /api/admin 1",
    "PUT /api/admin 1",
    "POST /api/members 1",
    "PUT /api/members 1",
    "DELETE /api/members 1",
    "PUT /api/household 1",
  ]);
  expect(reads.filter((path) => path === "/api/admin")).toHaveLength(2);
  await page.reload();
  await expect(name).toHaveValue("My draft");
  await expect(page.getByRole("combobox", { name: "Time zone" })).toHaveText("Asia/Tokyo");
});

test("keeps protected reads off Settings and waits for a deliberate sign-in retry", async ({
  page,
  adminHousehold,
}) => {
  const url = `${adminHousehold}/api/admin`;
  let attempts = 0;
  await page.route(`${url}/access`, (route) => route.fulfill({ json: { mode: "protected" } }));
  await page.route(url, (route) => {
    attempts++;

    return attempts === 1
      ? route.fulfill({ status: 401, json: new AdminRequired() })
      : route.continue();
  });
  await page.goto(`${adminHousehold}/settings?density=wall`);
  await expect(
    page.getByText("Sign in to edit the household name, members and time zone."),
  ).toBeVisible();
  const add = page.getByRole("button", { name: "Add member", exact: true });
  const zone = page.getByRole("combobox", { name: "Time zone", exact: true });
  await expect(add).toHaveCount(0);
  await expect(zone).toHaveCount(0);
  expect(attempts).toBe(0);
  await page.getByRole("link", { name: "Open household administration" }).click();
  const retry = page.getByRole("button", { name: "Sign in again" });
  await expect(retry).toBeVisible();
  await expect(add).toHaveCount(0);
  await expect(zone).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(retry).toBeEnabled();
  expect(attempts).toBe(1);
  await retry.press("Enter");
  await expect(add).toBeVisible();
  await expect(zone).toBeVisible();
  expect(attempts).toBe(2);
  expect((await add.boundingBox())?.height).toBeGreaterThanOrEqual(56);
});

test("Settings keeps both drafts when restoring visibility triggers a failed access check @phone", async ({
  page,
  adminHousehold,
}) => {
  const url = adminHousehold + "/api/admin/access";
  await page.goto(adminHousehold + "/settings");
  await page.getByRole("button", { name: "Add member" }).click();
  const member = page.getByRole("textbox", { name: "Name", exact: true });
  const zone = page.getByRole("combobox", { name: "Time zone" });
  await member.fill("Not saved");
  await pickTimeZone(zone, "Asia/Tokyo");
  await page.route(url, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.evaluate(() => {
    for (const value of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
  const warning = page.getByText(/Couldn’t check administrator access/);
  await expect(warning).toBeVisible();
  await expect(member).toHaveValue("Not saved");
  await expect(zone).toHaveText("Asia/Tokyo");
  await page.waitForResponse((response) => response.url() === url && response.ok());
  await expect(warning).toBeHidden();
  await expect(member).toHaveValue("Not saved");
  await expect(zone).toHaveText("Asia/Tokyo");
});

test("Save name keeps keyboard focus for retry and leaves the tab order after success @phone", async ({
  page,
  adminHousehold,
}) => {
  await page.goto(adminHousehold + "/admin");
  const name = page.getByRole("textbox", { name: "Household name" });
  const save = page.getByRole("button", { name: "Save name" });
  await name.fill("Keyboard household");
  await page.route(adminHousehold + "/api/admin", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await save.press("Enter");
  await expect(page.getByText(/Couldn’t confirm the save/)).toBeVisible();
  await expect(save).toBeFocused();
  await expect(name).toHaveValue("Keyboard household");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Household name saved.")).toBeVisible();
  await expect(save).toHaveJSProperty("disabled", true);
  await expect(save).not.toBeFocused();
  await expect(name).toHaveValue("Keyboard household");
});

test("setup keeps drafts on their own steps across peer changes and uses the saved calendar zone @wall", async ({
  page,
  adminHousehold,
  request,
}) => {
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const finish = page.getByRole("link", { name: "Finish and open Today" });
  const zone = page.getByRole("combobox", { name: "Time zone", exact: true });
  const member = page.getByRole("textbox", { name: "Name", exact: true });
  await page.goto(adminHousehold + "/admin?density=wall");
  await button("Guided setup").press("Enter");
  await button(/^Time zone/).press("Enter");
  await pickTimeZone(zone, "Asia/Tokyo");
  await button("Next: Family members").press("Enter");
  await button("Add member").click();
  await member.fill("Rowan");
  await expect(
    await request.post(adminHousehold + "/api/members", {
      data: { name: "Robin", colour: "#27634c", id: "robin" },
    }),
  ).toBeOK();
  await expect(button("Edit Robin")).toBeVisible();
  await expect(member).toHaveValue("Rowan");
  await button("Setup overview").click();
  await expect(button("Family members")).toBeVisible();
  await expect(button("Family members")).toHaveAccessibleDescription("1 member · Unsaved changes");
  await expect(finish).toHaveCount(0);
  await expect(button("Time zone")).toHaveAccessibleDescription(/Unsaved changes$/u);
  await button("Time zone").click();
  await expect(zone).toHaveText("Asia/Tokyo");
  await button("Save time zone").click();
  await expect(page.getByText("Household time zone saved.")).toBeVisible();
  await button("Next: Family members").click();
  await expect(member).toHaveValue("Rowan");
  await button("Save member").click();
  await expect(button("Edit Rowan")).toBeVisible();
  await button("Next: Calendars").click();
  await button("Add calendar").click();
  await expect(zone).toHaveText("Asia/Tokyo");
  const calendarName = page.getByRole("textbox", { name: "Calendar name" });
  await calendarName.fill("School days");
  await button("Review setup").click();
  await expect(finish).toHaveCount(0);
  await expect(button("Calendars")).toHaveAccessibleDescription("None yet · Unsaved changes");
  await button("Calendars").click();
  await expect(calendarName).toHaveValue("School days");
  await button("Create calendar").click();
  await expect(page.getByText("Calendar created.")).toBeVisible();
  await button("Review setup").click();
  await expect(button("Calendars")).toBeVisible();
  await expect(button("Calendars")).toHaveAccessibleDescription("1 calendar");
  await expect(finish).toHaveAttribute("href", "/today?density=wall");
});

test("failed setup reads stay distinct from empty lists and recover on request @phone", async ({
  page,
  adminHousehold,
}) => {
  const calendars = adminHousehold + "/api/calendars";
  await page.route(calendars, (r) => r.abort());
  await page.goto(adminHousehold + "/admin");
  await page.getByRole("button", { name: "Guided setup" }).click();
  await expect(page.getByRole("button", { name: "Calendars", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Calendars", exact: true }),
  ).toHaveAccessibleDescription("Couldn’t load");
  await failReadsUntilNextClick(page, "/api/calendars");
  await page.unroute(calendars);
  await page
    .getByRole("button", { name: "Try again to load members and calendars" })
    .press("Enter");
  await expect(page.getByRole("button", { name: "Calendars", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Calendars", exact: true }),
  ).toHaveAccessibleDescription("None yet");
  await expect(page.getByRole("region", { name: "Setup overview" })).toBeFocused();
  await page.getByRole("button", { name: "Close guide" }).press("Enter");
  await expect(page.getByRole("button", { name: "Guided setup" })).toBeFocused();
});

test("setup keeps the chosen ICS feed and defaults to the effective board zone @phone", async ({
  page,
  adminHousehold,
  request,
}) => {
  const alias = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };
  const aliases = adminHousehold + "/api/ics-feed-aliases";
  const timeZone = "Pacific/Auckland";
  await expect(
    await request.put(adminHousehold + "/api/household/time-zone", {
      data: { timeZone, version: 0 },
    }),
  ).toBeOK();
  let failing = true;
  await page.route(aliases, (r) => (failing ? r.abort() : r.fulfill({ json: [alias] })));
  const writes: unknown[] = [];
  await page.route(aliases + "/" + alias.id + "/subscription", (r) => {
    writes.push(r.request().postDataJSON());

    return r.abort();
  });
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await page.goto(adminHousehold + "/admin");
  await button("Guided setup").click();
  await expect(button("Calendars")).toHaveAccessibleDescription("None yet");
  await button("Calendars").click();
  await expect(page.getByText("Couldn’t check for available ICS feeds.")).toBeVisible();
  await failReadsUntilNextClick(page, "/api/ics-feed-aliases");
  failing = false;
  await button("Retry feed choices").press("Enter");
  await expect(page.getByRole("group", { name: "ICS feeds" })).toBeFocused();
  await button("Add ICS subscription").click();
  const setup = page.getByRole("form", { name: "Add ICS subscription" });
  const feed = setup.getByRole("combobox", { name: "Feed" });
  await expect(setup.getByRole("combobox", { name: "Time zone" })).toHaveText(timeZone);
  await feed.click();
  await page.getByRole("option", { name: alias.label }).click();
  await setup.getByRole("combobox", { name: "Owner" }).click();
  await page.getByRole("option", { name: "No owner" }).click();
  await button("Subscribe").click();
  await expect(button("Retry subscription")).toBeVisible();
  await button("Review setup").click();
  await expect(page.getByRole("link", { name: "Finish and open Today" })).toHaveCount(0);
  await expect(button("Calendars")).toHaveAccessibleDescription(/Unsaved changes$/u);
  await button("Calendars").click();
  await expect(feed).toHaveText(alias.label);
  expect(writes).toEqual([{ ownerId: null, timeZone }]);
  await setup.getByRole("button", { name: "Cancel" }).click();
  await button("Review setup").click();
  await expect(page.getByRole("link", { name: "Finish and open Today" })).toBeVisible();
});

test("guided member and time zone steps recover access in place without losing edits @phone", async ({
  page,
  adminHousehold,
}) => {
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await page.goto(adminHousehold + "/admin");
  const name = page.getByRole("textbox", { name: "Household name" });
  await name.fill("X");
  await name.clear();
  await button("Guided setup").click();
  await expect(page.getByRole("link", { name: "Finish and open Today" })).toBeVisible();
  await button(/^Family members/).click();
  await button("Add member").click();
  const member = page.getByRole("textbox", { name: "Name", exact: true });
  await member.fill("Morgan");
  await page.route(adminHousehold + "/api/members", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 401, json: new AdminRequired() })
      : route.continue(),
  );
  await button("Save member").press("Enter");
  await expect(page.getByText(/Refresh access in Household administration/)).toBeVisible();
  await page.unroute(adminHousehold + "/api/members");
  await page.route(
    adminHousehold + "/api/admin",
    (route) => route.fulfill({ status: 401, json: new AdminRequired() }),
    { times: 1 },
  );
  await button("Refresh access").press("Enter");
  await expect(button("Sign in again")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /Add family members/ })).toBeFocused();
  await expect(member).toHaveValue("Morgan");
  await button("Save member").click();
  await expect(button("Edit Morgan")).toBeVisible();
  await button("Setup overview").click();
  await button(/^Time zone/).click();
  const zone = page.getByRole("combobox", { name: "Time zone" });
  await pickTimeZone(zone, "Asia/Tokyo");
  await button("Refresh access").press("Enter");
  await expect(page.getByRole("heading", { name: /Set the time zone/ })).toBeFocused();
  await expect(zone).toHaveText("Asia/Tokyo");
});

test("reserves the roster while editing a new member in administration @wall", async ({
  adminHousehold,
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });

  for (const name of ["Ada", "Robin", "Kit", "Long last name with several words", "Zoe"]) {
    await expect(
      await request.post(adminHousehold + "/api/members", {
        headers: { "X-Fridgedoor-Admin": "1" },
        data: { id: name.toLowerCase().replaceAll(" ", "-"), name, colour: "#27634c" },
      }),
    ).toBeOK();
  }

  const held = Promise.withResolvers<void>();
  await page.route("**/api/members", async (route) => {
    await held.promise;
    await route.continue();
  });

  try {
    await page.goto(adminHousehold + "/admin?density=wall");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "24px";
    });
    const zone = page.getByRole("heading", { name: "Household time zone" });
    const position = () => zone.evaluate((el) => el.getBoundingClientRect().top + scrollY);
    await expect(zone).toBeVisible();
    await page.getByRole("button", { name: "Add member", exact: true }).tap();
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await input.fill("New member");
    await page.evaluate(() => document.fonts.ready);
    const top = await position();
    const inputTop = await input.evaluate((el) => el.getBoundingClientRect().top);
    held.resolve();
    const last = page.getByRole("button", { name: "Edit Zoe" });
    await expect(last).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("New member");
    expect(await position()).toBe(top);
    expect(await input.evaluate((el) => el.getBoundingClientRect().top)).toBe(inputTop);
    await expect(page.getByText("Scroll for all 5 members")).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).tap();
    await page.getByRole("button", { name: "Add member", exact: true }).focus();

    for (let index = 0; index < 5; index++) {
      await page.keyboard.press("Tab");
    }

    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.press("Enter");
    await expect(input).toHaveValue("Zoe");
  } finally {
    held.resolve();
  }
});
