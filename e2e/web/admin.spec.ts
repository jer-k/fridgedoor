import { AdminRequired } from "../../packages/domain/src/admin.ts";
import { expect, test as base } from "@playwright/test";
import { isolatedHousehold } from "../support/isolated-household.ts";

const test = base.extend<{ adminHousehold: string }>({
  adminHousehold: ({ page }, use) => isolatedHousehold(page, use, { adminDemo: true }),
});

test("edits the public demo with deliberate writes and reviews a competing name @pg", async ({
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
  await page.getByRole("link", { name: "Household administration" }).click();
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

  await page.getByRole("combobox", { name: "Time zone" }).selectOption("Asia/Tokyo");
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
  await expect(page.getByRole("combobox", { name: "Time zone" })).toHaveValue("Asia/Tokyo");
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
  await page.getByRole("link", { name: "Household administration" }).click();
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
  await zone.selectOption("Asia/Tokyo");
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
  await expect(zone).toHaveValue("Asia/Tokyo");
  await page.waitForResponse((response) => response.url() === url && response.ok());
  await expect(warning).toBeHidden();
  await expect(member).toHaveValue("Not saved");
  await expect(zone).toHaveValue("Asia/Tokyo");
});

test("Save name keeps keyboard focus after a failed save and a successful retry @phone", async ({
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
  await expect(save).toBeFocused();
  await expect(name).toHaveValue("Keyboard household");
});
