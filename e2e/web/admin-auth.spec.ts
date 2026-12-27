import { expect, test as base } from "@playwright/test";
import { pickTimeZone } from "../support/pick-time-zone.ts";
import { isolatedHousehold } from "../support/isolated-household.ts";

base("shared Vite keeps the browser Host for deliberate demo writes @phone", async ({ page }) => {
  await page.goto("/api/admin/access");
  expect(
    await page.evaluate(async () => {
      const access = await fetch("/api/admin/access");

      const result = await fetch("/api/admin", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Fridgedoor-Admin": "1" },
        body: JSON.stringify({ name: "Synthetic", version: 2147483647 }),
      });

      return [await access.json(), result.status];
    }),
  ).toEqual([{ mode: "demo" }, 409]);
});

base(
  "blank runtime credentials disable all administration even with the demo flag",
  async ({ page, request }) => {
    await isolatedHousehold(
      page,
      async (origin) => {
        expect(await (await request.get(origin + "/api/admin/access")).json()).toEqual({
          mode: "misconfigured",
        });
        expect(
          (
            await request.post(origin + "/api/members", {
              data: { id: "test", name: "Demo", colour: "blue" },
            })
          ).status(),
        ).toBe(403);
      },
      { adminDemo: true, adminCredentials: { email: "", password: "" } },
    );
  },
);

const adminCredentials = { email: "orchard@example.test", password: "synthetic:local pass" };

const test = base.extend<{ installation: string }>({
  installation: ({ page }, use) =>
    isolatedHousehold(page, use, { adminCredentials, adminDemo: true }),
});

test("a fresh shared wall never asks for credentials and cancellation waits for deliberate retry @phone", async ({
  page,
  installation,
}) => {
  let prompts = 0;
  page.on("request", (request) => {
    if (request.url() === installation + "/api/admin" && request.method() === "GET") prompts++;
  });
  await page.goto(installation + "/today?density=wall");
  await expect(page).toHaveTitle(/Today/);
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page).toHaveTitle(/Tasks/);
  await expect(page.getByRole("link", { name: "Add household members" })).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveTitle(/Settings/);
  await expect(
    page.getByText("Sign in to edit the household name, members and time zone."),
  ).toBeVisible();
  expect(prompts).toBe(0);
  await page.goto(installation + "/admin");
  const retry = page.getByRole("button", { name: "Sign in again" });
  await expect(retry).toBeVisible();
  expect(prompts).toBe(1);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));

    for (const value of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }

    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect(retry).toBeEnabled();
  expect(prompts).toBe(1);

  const denied = page.waitForResponse(
    (response) => response.url() === installation + "/api/admin" && response.status() === 401,
  );

  await retry.click();
  await denied;
  await expect(retry).toBeEnabled();
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page).toHaveTitle(/Tasks/);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveTitle(/Settings/);
  expect(prompts).toBe(2);
});

test.describe("browser HTTP Basic", () => {
  test.use({
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });
  test("guides a fresh household from Tasks and resumes saved setup without requiring a shared zone or calendars @pg @phone", async ({
    page,
    installation,
    request,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
    const start = button("Guided setup");
    const finish = page.getByRole("link", { name: "Finish and open Today" });
    const reads: string[] = [];
    page.on("request", (r) => {
      if (r.url() === installation + "/api/admin" && r.method() === "GET") reads.push(r.url());
    });
    await page.goto(installation + "/tasks?view=by-person");
    await page.getByRole("link", { name: "Add household members" }).tap();
    await expect(page.getByText(/for guided setup/)).toBeVisible();
    expect(reads).toHaveLength(0);
    await page.getByRole("link", { name: "Open household administration" }).tap();
    await start.tap();
    await expect(page.getByRole("heading", { name: "Set up your household" })).toBeFocused();
    await expect(button(/Family members None yet/)).toBeVisible();
    await expect(button(/Time zone Each device’s time zone/)).toBeVisible();
    await button(/Household name Not named yet/).tap();
    await page.getByRole("textbox", { name: "Household name" }).fill("Cedar House");
    await button("Save name").tap();
    await expect(page.getByText("Household name saved.")).toBeVisible();
    await button("Next: Time zone").tap();
    await expect(button("Save time zone")).toBeDisabled();
    await button("Next: Family members").tap();
    await page.reload();
    await start.tap();
    const resumedReads = reads.length;
    await expect(button(/Household name Cedar House/)).toBeVisible();
    await button(/Family members None yet/).tap();
    await button("Add member").tap();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Jules");
    await button("Save member").tap();
    await expect(button("Edit Jules")).toBeVisible();
    await button("Next: Calendars").tap();
    await expect(page.getByText(/Anyone on your household network/)).toBeVisible();
    await button("Review setup").tap();
    await expect(button(/Family members 1 member/)).toBeVisible();
    await expect(button(/Calendars None yet/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await finish.tap();
    await expect(page).toHaveURL(installation + "/today?view=by-person");
    await page.getByRole("link", { name: "Tasks", exact: true }).tap();
    await expect(button("Add task")).toBeEnabled();
    await page.getByRole("tab", { name: "My routine" }).tap();
    await expect(button("Jules")).toBeVisible();
    expect(reads).toHaveLength(resumedReads);
    await page.goto(installation + "/admin");
    await expect(start).toBeVisible();
    await expect(button("Edit Jules")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Set up your household" })).toHaveCount(0);

    expect(await (await request.get(installation + "/api/household/time-zone")).json()).toEqual({
      timeZone: null,
      version: 0,
    });
  });

  test("native authentication covers all household writes and rejects another origin @phone", async ({
    page,
    installation,
    baseURL,
    request,
  }) => {
    await page.goto(installation + "/admin");
    const field = page.getByRole("textbox", { name: "Household name" });
    await field.fill("Apple Orchard");

    const saved = page.waitForResponse(
      (response) =>
        response.url() === installation + "/api/admin" && response.request().method() === "PUT",
    );

    await page.getByRole("button", { name: "Save name" }).click();
    expect((await saved).status()).toBe(200);
    const member = page.getByRole("textbox", { name: "Name", exact: true });
    await page.getByRole("button", { name: "Add member" }).click();
    await member.fill("Robin");
    await page.getByRole("button", { name: "Save member" }).click();
    await page.getByRole("button", { name: "Edit Robin" }).click();
    await member.fill("Rae");
    await page.getByRole("button", { name: "Save member" }).click();
    await expect(page.getByRole("button", { name: "Edit Rae" })).toBeEnabled();
    await pickTimeZone(page.getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    await page.getByRole("button", { name: "Save time zone" }).click();
    await expect(page.getByText("Household time zone saved.")).toBeVisible();
    await page.getByRole("button", { name: "Edit Rae" }).click();
    await page.getByRole("button", { name: "Remove member" }).click();
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await expect(page.getByRole("button", { name: "Add member" })).toBeVisible();
    expect(await (await request.get(installation + "/api/members")).json()).toEqual([]);
    const peer = await page.context().newPage();
    await peer.goto(baseURL + "/api/health");
    expect(new URL(peer.url()).origin).not.toBe(installation);

    const denied = await peer.evaluate(async (origin) => {
      try {
        await fetch(origin + "/api/admin", {
          method: "PUT",
          credentials: "include",
          headers: { "content-type": "application/json", "x-fridgedoor-admin": "1" },
          body: JSON.stringify({ name: "Other origin", version: 1 }),
        });

        return false;
      } catch {
        return true;
      }
    }, installation);

    expect(denied).toBe(true);
    await peer.close();
    await page.reload();
    await expect(field).toHaveValue("Apple Orchard");
    await expect(page.getByRole("combobox", { name: "Time zone" })).toHaveText("Asia/Tokyo");
  });
});
