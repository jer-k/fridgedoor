import { expect, test, type Page } from "@playwright/test";
import { isolatedHousehold } from "../support/isolated-household.ts";

const adminCredentials = { email: "display@example.test", password: crypto.randomUUID() };

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });

async function approve(phone: Page, wall: Page, name: string) {
  await button(wall, "Get pairing code").click();
  const value = wall.locator(".pairing-code");
  await expect(value).toBeVisible();
  const code = (await value.innerText()).toLowerCase();
  expect(/^[2-9a-hj-np-z]{4} [2-9a-hj-np-z]{4}$/u.test(code)).toBe(true);
  await phone.getByRole("textbox", { name: "Display name" }).fill(name);
  await phone.getByRole("textbox", { name: "Pairing code" }).fill(" " + code + " ");
  await expect(wall.getByText(/Linked as/u)).toHaveCount(0);
  await button(phone, "Approve display").press("Enter");
}

test("an admin phone links a wall without a wall login and changes only the next launch @phone @pg", async ({
  page: wall,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  const protectedReads: string[] = [];
  wall.on("request", (req) => {
    const path = new URL(req.url()).pathname;

    if (path === "/api/admin" || path.startsWith("/api/admin/displays")) protectedReads.push(path);
  });
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await wall.goto(origin + "/settings?density=wall");
        await phone.goto(origin + "/admin");
        await button(phone, "Manage displays").click();
        await expect(phone.getByText("No displays linked yet.")).toBeVisible();
        await approve(phone, wall, "Kitchen");
        const edit = button(phone, /^Edit Kitchen · /u);
        await expect(edit).toHaveCount(1);
        await wall.reload();
        await expect(wall.getByText("Linked as Kitchen")).toBeVisible();
        await expect(wall.locator(".pairing-code")).toHaveCount(0);
        await wall.goto(origin + "/tasks?density=wall");
        await expect(wall.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
        await edit.click();
        await phone.getByRole("textbox", { name: "Display name" }).fill("Den");
        await phone.getByRole("combobox", { name: "Open from home" }).selectOption("today");
        await phone.getByRole("combobox", { name: "Home layout" }).selectOption("wall");
        await phone.getByRole("checkbox", { name: /Return to Today/u }).check();
        await button(phone, "Save display").click();
        await expect(button(phone, /^Edit Den · /u)).toBeEnabled();
        await expect(wall).toHaveURL(origin + "/tasks?density=wall");
        await wall.goto(origin + "/");
        await expect(wall).toHaveURL(origin + "/today?density=wall");
        await wall.goto(origin + "/settings");
        await expect(wall.getByText("Linked as Den")).toBeVisible();
        await button(wall, "Unlink this display").click();
        await button(wall, "Confirm unlink").click();
        await expect(button(wall, "Get pairing code")).toBeEnabled();
        await button(phone, "Refresh displays").click();
        await expect(phone.getByText("No displays linked yet.")).toBeVisible();
        await wall.goto(origin + "/");
        await expect(wall).toHaveURL(origin + "/today?density=wall");
        expect(protectedReads).toEqual([]);
      } finally {
        await phone.close();
      }
    },
    { adminCredentials },
  );
});

test("recovers a lost approval and refuses a stale edit after re-pairing the same display and leaves a removable link after browser data is cleared @phone", async ({
  page: wall,
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await wall.goto(origin + "/settings");
        await phone.goto(origin + "/admin");
        await button(phone, "Manage displays").click();
        const approval = "**/api/admin/displays/approve";
        await phone.route(
          approval,
          async (route) => {
            const sent = await route.fetch();
            expect(sent.status()).toBe(200);
            await route.abort();
          },
          { times: 1 },
        );
        await approve(phone, wall, "Den");
        await expect(phone.getByText(/Couldn’t confirm approval/u)).toBeVisible();
        await button(phone, "Refresh displays").click();

        const edit = button(phone, /^Edit Den · /u);
        await expect(edit).toBeEnabled();
        await wall.reload();
        const linked = wall.getByText("Linked as Den");
        await expect(linked).toBeVisible();
        await edit.click();
        await phone.getByRole("textbox", { name: "Display name" }).fill("Stale");
        await button(wall, "Unlink this display").click();
        await button(wall, "Confirm unlink").click();
        const peer = await phone.context().newPage();
        await peer.goto(origin + "/admin");
        await button(peer, "Manage displays").click();
        await approve(peer, wall, "Den");
        await expect(button(peer, /^Edit Den · /u)).toBeEnabled();
        await peer.close();

        const rejected = phone.waitForResponse(
          (r) => r.request().method() === "PUT" && r.url() === origin + "/api/admin/displays",
        );

        await button(phone, "Save display").click();
        expect((await rejected).status()).toBe(409);
        await expect(phone.getByText(/was unlinked elsewhere/u)).toBeVisible();
        await button(phone, "Refresh displays").click();
        await expect(phone.getByText(/original link is gone/u)).toBeVisible();
        await expect(button(phone, "Save display")).toBeDisabled();
        await button(phone, "Cancel").click();
        await expect(edit).toBeEnabled();
        await wall.reload();
        await expect(linked).toBeVisible();
        const oldId = await wall.evaluate(() => localStorage.getItem("fridgedoor.display-id"));
        await wall.evaluate(async () => {
          localStorage.clear();
          await new Promise<void>((resolve, reject) => {
            const drop = indexedDB.deleteDatabase("fridgedoor-display-pairing");
            drop.onsuccess = () => resolve();
            drop.onerror = () => reject(drop.error);
          });
        });
        await wall.reload();
        await expect(button(wall, "Get pairing code")).toBeVisible();
        expect(
          await wall.evaluate(() => localStorage.getItem("fridgedoor.display-id")),
        ).not.toEqual(oldId);
        await button(phone, "Refresh displays").click();
        await button(phone, /^Unlink Den · /u).click();
        await button(phone, "Confirm unlink").click();
        await expect(phone.getByText("No displays linked yet.")).toBeVisible();
      } finally {
        await context.close();
      }
    },
    { adminDemo: true },
  );
});

test("serializes pairing starts across tabs and keeps the code through an access outage @phone", async ({
  page,
}) => {
  await isolatedHousehold(
    page,
    async (origin) => {
      await page.goto(origin + "/settings");
      await expect(button(page, "Get pairing code")).toBeEnabled();
      const other = await page.context().newPage();
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let starts = 0;

      try {
        await other.goto(origin + "/settings");
        await expect(button(other, "Get pairing code")).toBeEnabled();
        await page.context().route("**/api/display-pairing/start", async (route) => {
          starts++;
          held.resolve();
          await release.promise;
          await route.continue();
        });
        await button(page, "Get pairing code").click();
        await held.promise;
        await button(other, "Get pairing code").click();
        await expect(other.getByText(/Pairing may still be finishing/u)).toBeVisible();
        expect(starts).toBe(1);
        release.resolve();
        const code = page.locator(".pairing-code");
        await expect(code).toBeVisible();
        const initial = await code.innerText();
        await page.route(origin + "/api/admin/access", (route) => route.fulfill({ status: 503 }));
        await page.evaluate(() => {
          for (const value of ["hidden", "visible"]) {
            Object.defineProperty(document, "visibilityState", { configurable: true, value });
            document.dispatchEvent(new Event("visibilitychange"));
          }
        });
        await expect(page.getByText(/Couldn’t check administrator access/u)).toBeVisible();
        expect((await code.innerText()) === initial).toBe(true);
        await other.reload();
        await expect(other.getByText(/Waiting for approval/u)).toBeVisible();
        await expect(other.locator(".pairing-code")).toHaveCount(0);
        expect(starts).toBe(1);
      } finally {
        release.resolve();
        await other.close();
      }
    },
    { adminDemo: true },
  );
});

test("a stale Settings tab cannot reuse a revoked browser proof for the next link @phone @pg", async ({
  page: wall,
  browser,
}) => {
  await isolatedHousehold(
    wall,
    async (origin) => {
      const phone = await browser.newPage();
      const stale = await wall.context().newPage();

      try {
        const settings = origin + "/settings";
        await wall.goto(settings);
        await expect(button(wall, "Get pairing code")).toBeEnabled();
        await stale.goto(settings);
        await expect(button(stale, "Get pairing code")).toBeEnabled();
        await phone.goto(origin + "/admin");
        await button(phone, "Manage displays").click();
        await wall.route("**/api/display-pairing/status", (route) => route.abort());
        await approve(phone, wall, "First");
        await expect(button(phone, /^Edit First · /u)).toBeEnabled();

        const previous = await wall.evaluateHandle(async () => {
          const id = localStorage.getItem("fridgedoor.display-id");

          if (!id) throw new Error("No display ID");

          const token = await new Promise<string>((resolve, reject) => {
            const open = indexedDB.open("fridgedoor-display-pairing", 1);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const entry = db.transaction("proofs").objectStore("proofs").get(id);
              entry.onsuccess = () => resolve(entry.result.token);
              entry.onerror = () => reject(entry.error);
              db.close();
            };
          });

          return { id, token };
        });

        await button(phone, /^Unlink First · /u).click();
        await button(phone, "Confirm unlink").click();
        await expect(phone.getByText("No displays linked yet.")).toBeVisible();
        await approve(phone, stale, "Second");
        await expect(button(phone, /^Edit Second · /u)).toBeEnabled();
        await wall.unroute("**/api/display-pairing/status");

        const { linkId, preferences } = (
          await (await phone.request.get(origin + "/api/admin/displays")).json()
        )[0];

        const result = await wall.evaluate(
          async ({ previous, linkId }) => {
            const post = (operation: string, body: Record<string, string>) =>
              fetch("/api/display-pairing/" + operation, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Fridgedoor-Admin": "1" },
                body: JSON.stringify(body),
              });

            const { state } = await (await post("status", previous)).json();
            const response = await post("unlink", { ...previous, linkId });

            return { state, status: response.status, id: previous.id };
          },
          { previous, linkId },
        );

        await previous.dispose();
        expect(result).toEqual({ state: "unlinked", status: 409, id: preferences.id });
        await stale.reload();
        await expect(stale.getByText("Linked as Second")).toBeVisible();
      } finally {
        await stale.close();
        await phone.close();
      }
    },
    { adminDemo: true },
  );
});

test("a paired browser explicitly opts into private push, tests it and disconnects @pg", async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses Chromium service worker bindings");

  const phone = await browser.newPage({
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    page,
    async (origin) => {
      try {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.addInitScript(() => {
          Object.defineProperties(Notification, {
            permission: { get: () => sessionStorage.getItem("permission") ?? "default" },
            requestPermission: {
              value: async () => {
                sessionStorage.setItem("prompted", String(navigator.userActivation.isActive));
                const choice = sessionStorage.getItem("choice") ?? "default";
                sessionStorage.setItem("permission", choice);

                return choice;
              },
            },
          });

          const local = () =>
            sessionStorage.getItem("sub")
              ? {
                  endpoint: "https://web.push.apple.com/synthetic",
                  options: {
                    applicationServerKey: Uint8Array.from(
                      (sessionStorage.getItem("key") ?? "").split(",").map(Number),
                    ).buffer,
                  },
                  toJSON: () => ({ keys: { p256dh: "B" + "a".repeat(86), auth: "a".repeat(22) } }),
                  unsubscribe: async () => {
                    sessionStorage.removeItem("sub");

                    return true;
                  },
                }
              : null;

          Object.defineProperties(PushManager.prototype, {
            getSubscription: { value: async () => local() },
            subscribe: {
              value: async (options: PushSubscriptionOptionsInit) => {
                if (
                  !options.userVisibleOnly ||
                  !(options.applicationServerKey instanceof Uint8Array) ||
                  options.applicationServerKey.length !== 65
                )
                  throw new Error("Expected a VAPID key");

                if (local()) throw new Error("Release a stale subscription before subscribing");
                sessionStorage.setItem("key", options.applicationServerKey.toString());
                sessionStorage.setItem("sub", "yes");

                return local();
              },
            },
          });
        });
        const workerResponse = await page.request.get(origin + "/push-worker.js");
        expect(workerResponse.headers()["content-type"]).toContain("javascript");
        await page.goto(origin + "/settings");
        await expect(page.getByRole("heading", { name: "Push notifications" })).toHaveCount(0);
        await phone.goto(origin + "/admin");
        await button(phone, "Manage displays").click();
        await approve(phone, page, "Phone");
        await expect(button(phone, /^Edit Phone · /u)).toBeEnabled();
        await page.reload();
        const enable = button(page, "Turn on notifications");
        await expect(enable).toBeEnabled();
        expect(await page.evaluate(() => sessionStorage.getItem("prompted"))).toBeNull();
        await enable.click();
        await expect(page.getByText("Notifications remain off.")).toBeVisible();
        expect(await page.evaluate(() => sessionStorage.getItem("prompted"))).toBe("true");
        await page.evaluate(() => sessionStorage.setItem("choice", "granted"));
        await enable.click();
        await expect(page.getByText("Notifications are on.")).toBeVisible();
        expect(
          await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL),
        ).toBe(origin + "/push-worker.js");
        await page.reload();
        await button(page, "Send a test").click();
        await expect(page.getByText(/Test sent\./u)).toBeVisible();
        await button(page, "Send a test").click();
        await expect(page.getByText("Wait a minute between tests.")).toBeVisible();
        await button(page, "Turn off notifications").click();
        await expect(page.getByText("Notifications are off.")).toBeVisible();
        expect(await page.evaluate(() => sessionStorage.getItem("sub"))).toBeNull();
        await page.reload();
        await expect(enable).toBeEnabled();
        await page.evaluate(() => sessionStorage.setItem("sub", "expired"));
        await enable.click();
        await expect(page.getByText("Notifications are on.")).toBeVisible();
        expect(await page.evaluate(() => sessionStorage.getItem("sub"))).toBe("yes");
        await button(page, "Turn off notifications").click();
        await expect(enable).toBeEnabled();
        await page.evaluate(() => sessionStorage.setItem("choice", "denied"));
        await enable.click();
        await expect(page.getByText(/Notifications are blocked/u)).toBeVisible();
        await expect(enable).toHaveCount(0);
      } finally {
        await phone.close();
      }
    },
    { adminCredentials, simulatePush: true },
  );
});
