import { writeFile } from "node:fs/promises";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { isolatedHousehold } from "../support/isolated-household.ts";
import { settledAdmin } from "../support/settled-admin.ts";
import { syntheticCameraPhoto, syntheticSlide } from "../../apps/server/test/photos/sample.ts";

const adminCredentials = { email: "private@example.test", password: crypto.randomUUID() };

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });

async function openLibrary(phone: Page, origin: string) {
  await phone.goto(origin + "/admin");
  await settledAdmin(phone);
  await button(phone, "Manage photos").click();
  await phone.getByRole("textbox", { name: "Album name" }).fill("Garden");
  await button(phone, "Create album").click();
  await expect(button(phone, "Upload photos")).toBeEnabled();
}

async function upload(phone: Page, buffers: Buffer[]) {
  const picker = phone.waitForEvent("filechooser");
  await button(phone, "Upload photos").click();
  await (
    await picker
  ).setFiles(
    buffers.map((buffer, index) => ({
      name: "Synthetic " + index + ".jpg",
      mimeType: "image/jpeg",
      buffer,
    })),
  );
}

test("a phone prepares a rotated camera JPEG and keeps both successes in a mixed batch @phone", async ({
  page,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    page,
    async (origin) => {
      try {
        const camera = await syntheticCameraPhoto();
        expect(camera.byteLength).toBeGreaterThan(2 * 1024 * 1024);
        const uploads: number[] = [];
        phone.on("request", (request) => {
          if (request.url().endsWith("/api/admin/photos/upload"))
            uploads.push(request.postDataBuffer()?.byteLength ?? 0);
        });
        await openLibrary(phone, origin);
        await upload(phone, [camera, Buffer.from("not a JPEG"), await syntheticSlide()]);
        await expect(phone.getByText("2 of 3 uploaded.")).toBeVisible();
        await expect(phone.getByText(/Photo 2 · Export as JPEG/u)).toBeVisible();
        await expect(button(phone, "Garden (2)")).toBeEnabled();
        expect(uploads).toHaveLength(2);
        expect(Math.max(...uploads)).toBeLessThan(710000);
        const thumb = phone.getByRole("img", { name: "Photo 1", exact: true });
        await expect
          .poll(() =>
            thumb.evaluate((canvas) => {
              if (
                !(canvas instanceof HTMLCanvasElement) ||
                canvas.height !== 192 ||
                canvas.width !== 144
              )
                return false;
              const context = canvas.getContext("2d");

              if (!context) return false;
              const top = context.getImageData(72, 45, 1, 1).data;
              const bottom = context.getImageData(72, 145, 1, 1).data;

              return (
                Number(top[0]) > Number(top[2]) + 60 && Number(bottom[2]) > Number(bottom[0]) + 60
              );
            }),
          )
          .toBe(true);
        expect(
          await phone.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(320);
        await button(phone, "Remove from album · Photo 1").click();
        await expect(button(phone, "Garden (1)")).toBeEnabled();
        await button(phone, "Add to album · Photo 1").click();
        await expect(button(phone, "Garden (2)")).toBeEnabled();
        expect(uploads).toHaveLength(2);
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

async function link(phone: Page, wall: Page, origin: string) {
  await wall.goto(origin + "/settings?density=wall");
  const display = wall.getByRole("region", { name: "Display", exact: true });
  const id = await display.getByText(/^[0-9a-f-]{36}$/u).innerText();
  await expect(
    await wall.request.put(origin + "/api/displays/" + id + "/screensaver", {
      data: { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 10 },
    }),
  ).toBeOK();
  await phone.goto(origin + "/admin");
  await settledAdmin(phone);
  await button(phone, "Manage displays").click();
  await button(wall, "Get pairing code").click();
  const code = await wall.locator(".pairing-code").innerText();
  await phone.getByRole("textbox", { name: "Display name" }).fill("Kitchen");
  await phone.getByRole("textbox", { name: "Pairing code" }).fill(code);
  await button(phone, "Approve display").press("Enter");
  await expect(button(phone, /^Edit Kitchen · /u)).toBeVisible();
  await wall.reload();
  await expect(wall.getByText("Linked as Kitchen")).toBeVisible();
}

async function assign(phone: Page) {
  await button(phone, /^Assign to Kitchen · /u).click();
  await button(phone, "Confirm").press("Enter");
  await expect(phone.getByText(/Kitchen · .+ — .+ · pending/u)).toBeVisible();
}

async function startAlbum(phone: Page, wall: Page, origin: string, offline: boolean) {
  await link(phone, wall, origin);
  await populate(phone, wall, origin, offline);
}

async function populate(phone: Page, wall: Page, origin: string, offline: boolean) {
  await openLibrary(phone, origin);
  await upload(phone, [await syntheticSlide()]);
  await expect(button(phone, "Garden (1)")).toBeEnabled();
  await assign(phone);
  await button(wall, "Check for album").click();
  const input = wall.getByRole("textbox", { name: "Photo code" });
  await input.fill(await phone.locator(".photo-code").innerText());

  if (offline)
    await wall.getByRole("checkbox", { name: "Keep offline copies for 15 minutes" }).click();
  await button(wall, "Approve album").click();
  await expect(wall.getByText(/Showing Garden when the screensaver/u)).toBeVisible();
}

async function sleep(wall: Page, origin: string) {
  const now = Date.now();
  await wall.clock.install({ time: now });
  await wall.clock.pauseAt(now + 1000);
  await keepHouseholdChangesAlive(wall);
  await wall.addInitScript(() => {
    const browser: Window = window;
    const timer = browser.setTimeout.bind(browser);
    browser.setTimeout = (callback, delay, ...args) => {
      if (delay !== undefined && delay >= 119000 && delay <= 120000)
        document.documentElement.dataset["idle"] = "yes";

      return timer(callback, delay, ...args);
    };
  });
  await wall.goto(origin + "/tasks?density=wall");
  await expect(wall.locator("html")).toHaveAttribute("data-idle", "yes");
  await wall.clock.fastForward(121000);
  await expect(button(wall, "Wake display")).toBeVisible();
  await wall.clock.resume();
}

test("the linked wall approves an album separately and follows edits and revocation without a login @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  const forbidden: string[] = [];
  wall.on("request", (request) => {
    const url = new URL(request.url());

    if (url.pathname.startsWith("/api/admin") && url.pathname !== "/api/admin/access")
      forbidden.push(url.pathname);
  });
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await startAlbum(phone, wall, origin, false);
        await sleep(wall, origin);
        const photo = wall.getByRole("img", { name: "Household album" });
        await expect(photo).toBeVisible();
        await button(phone, "Remove from album · Photo 1").click();
        await expect(button(phone, "Garden (0)")).toBeEnabled();
        await wall.clock.fastForward(5000);
        await expect(photo).toHaveCount(0, { timeout: 10000 });
        await expect(button(wall, "Wake display")).toBeVisible();
        await button(phone, "Add to album · Photo 1").click();
        await expect(button(phone, "Garden (1)")).toBeEnabled();
        await wall.clock.fastForward(5000);
        await expect(photo).toBeVisible({ timeout: 10000 });
        const revoke = button(phone, /^Revoke access for Kitchen/u);
        await revoke.click();
        await button(phone, "Confirm").press("Enter");
        await expect(revoke).toHaveCount(0);
        await wall.clock.fastForward(5000);
        await expect(photo).toHaveCount(0, { timeout: 10000 });
        await expect(wall.locator(".household-photo-slide")).toHaveAttribute("width", "0");
        expect(forbidden).toEqual([]);
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

async function copies(wall: Page, store: "trust" | "slides" = "slides") {
  return wall.evaluate(
    (store) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open("fridgedoor-household-album");
        request.onerror = () => reject(new Error("Storage unavailable"));
        request.onsuccess = () => {
          const db = request.result;
          const count = db.transaction(store).objectStore(store).count();
          count.onsuccess = () => resolve(count.result);
          count.onerror = () => reject(new Error("Could not count"));
          db.close();
        };
      }),
    store,
  );
}

test("offline approval expires after sleep and reconnect purges a removed photo @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await startAlbum(phone, wall, origin, true);
        await sleep(wall, origin);
        const photo = wall.getByRole("img", { name: "Household album" });
        await expect(photo).toBeVisible();
        await expect.poll(() => copies(wall)).toBe(1);
        await wall.context().setOffline(true);
        await button(phone, "Remove from album · Photo 1").click();
        await expect(button(phone, "Garden (0)")).toBeEnabled();
        await wall.clock.fastForward(12000);
        await expect(photo).toBeVisible();
        await wall.context().setOffline(false);
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(0);
        await expect(photo).toHaveCount(0);
        await button(phone, "Add to album · Photo 1").click();
        await expect(photo).toBeVisible({ timeout: 10000 });
        await expect.poll(() => copies(wall)).toBe(1);
        await wall.context().setOffline(true);
        await wall.clock.fastForward(16 * 60000);
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(0);
        await expect(photo).toHaveCount(0);
        await expect(button(wall, "Wake display")).toBeVisible();
      } finally {
        await wall.context().setOffline(false);
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

test("a reassignment needs new wall consent but no second code and a later stop clears copies @phone @landscape", async ({
  page: wall,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await startAlbum(phone, wall, origin, true);
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(1);
        await button(phone, "New album").click();
        await phone.getByRole("textbox", { name: "Album name" }).fill("Autumn");
        await button(phone, "Create album").click();
        await button(phone, "Add to album · Photo 1").click();
        await expect(button(phone, "Autumn (1)")).toBeEnabled();
        await assign(phone);
        await expect(phone.locator(".photo-code")).toHaveCount(0);
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(0);
        await button(wall, "Check for album").click();
        await expect(wall.getByText("Show Autumn and future updates here?")).toBeVisible();
        await expect(wall.getByRole("textbox", { name: "Photo code" })).toHaveCount(0);
        expect(await copies(wall)).toBe(0);
        await wall.getByRole("checkbox", { name: "Keep offline copies for 15 minutes" }).click();
        await button(wall, "Approve album").click();
        await expect(wall.getByText(/Showing Autumn when the screensaver/u)).toBeVisible();
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(1);
        await button(wall, "Stop album").click();
        await expect(wall.getByText("Household photos removed from this browser.")).toBeVisible();
        expect(await copies(wall)).toBe(0);
        await button(phone, "Refresh library").click();
        await expect(phone.getByText(/Kitchen · .+ — No album/u)).toBeVisible();
        await assign(phone);
        await expect(phone.locator(".photo-code")).toBeVisible();
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

test("a late approved slide cannot return after a revocation, and browser-only photos remain @phone", async ({
  page: wall,
  browser,
}, info) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    wall,
    async (origin) => {
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const finished = Promise.withResolvers<void>();

      try {
        await wall.route("**/screensaver/capability", async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: { ...(await response.json()), privatePhotosAllowed: true },
          });
        });
        await wall.route("**/wall-photos/slide", async (route) => {
          const response = await route.fetch();

          if (!response.ok()) return route.fulfill({ response });
          held.resolve();
          await release.promise;
          await route.fulfill({ response });
          finished.resolve();
        });
        await link(phone, wall, origin);
        const path = info.outputPath("synthetic-local.jpg");
        await writeFile(path, await syntheticSlide());
        const chooser = wall.waitForEvent("filechooser");
        await button(wall, "Choose private photos").click();
        await (await chooser).setFiles(path);
        await button(wall, "Save photos here").click();
        await button(wall, "Approve playback on this browser").click();
        await expect(wall.getByText(/Private playback is approved/u)).toBeVisible();
        await populate(phone, wall, origin, true);
        await held.promise;

        const stale = wall.waitForResponse(
          (response) => response.url().endsWith("/wall-photos/album") && response.status() === 403,
        );

        await button(phone, /^Revoke access for Kitchen/u).click();
        await button(phone, "Confirm").press("Enter");
        await expect(phone.getByText(/Kitchen · .+ — No album/u)).toBeVisible();
        await wall.evaluate(() => window.dispatchEvent(new Event("online")));
        await stale;
        await button(wall, "Check for album").click();
        await expect(wall.getByText(/No album is waiting/u)).toBeVisible();
        await button(wall, "Forget photo access").press("Enter");
        await expect.poll(() => copies(wall, "trust")).toBe(0);
        release.resolve();
        await finished.promise;
        expect(await copies(wall)).toBe(0);
        await sleep(wall, origin);
        await expect(wall.getByRole("img", { name: "Private photo", exact: true })).toBeVisible();
        await expect(wall.getByRole("img", { name: "Household album" })).toHaveCount(0);
        expect(await copies(wall)).toBe(0);
      } finally {
        release.resolve();
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

test("an interrupted approval reconciles once and a replacement link never inherits the photos @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await browser.newPage({
    viewport: { width: 320, height: 700 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        let approvals = 0;
        await wall.route("**/wall-photos/accept", async (route) => {
          const response = await route.fetch();
          await expect(response).toBeOK();
          approvals++;
          await route.abort();
        });
        await startAlbum(phone, wall, origin, true);
        expect(approvals).toBe(1);
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(1);
        await button(wall, "Unlink this display").click();
        await button(wall, "Confirm unlink").click();
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(0);
        await button(wall, "Get pairing code").click();
        await phone.goto(origin + "/admin");
        await settledAdmin(phone);
        await button(phone, "Manage displays").click();
        await phone.getByRole("textbox", { name: "Display name" }).fill("Kitchen");
        await phone
          .getByRole("textbox", { name: "Pairing code" })
          .fill(await wall.locator(".pairing-code").innerText());
        await button(phone, "Approve display").press("Enter");
        await expect(button(phone, /^Edit Kitchen · /u)).toBeVisible();
        await button(phone, "Manage photos").click();
        await button(phone, "Garden (1)").click();
        await assign(phone);
        await expect(phone.locator(".photo-code")).toBeVisible();
        await wall.reload();
        await button(wall, "Check for album").click();
        await expect(wall.getByRole("textbox", { name: "Photo code" })).toBeVisible();
        await expect(button(wall, "Approve album")).toBeDisabled();
        expect(approvals).toBe(1);
        expect(await copies(wall)).toBe(0);
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

const adminPhone = (browser: Browser) =>
  browser.newPage({
    viewport: { width: 320, height: 790 },
    httpCredentials: { username: adminCredentials.email, password: adminCredentials.password },
  });

test("hides household controls when protected with only browser photos enabled @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await adminPhone(browser);
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await phone.goto(origin + "/admin");
        await expect(button(phone, "Manage displays")).toBeEnabled();
        await expect(button(phone, "Manage photos")).toHaveCount(0);
        await wall.route("**/screensaver/capability", async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: { ...(await response.json()), privatePhotosAllowed: true },
          });
        });
        await wall.goto(origin + "/settings");
        await expect(button(wall, "Get pairing code")).toBeEnabled();
        await expect(
          wall.getByText("Private photos on this browser", { exact: true }),
        ).toBeVisible();
        await expect(button(wall, "Check for album")).toHaveCount(0);
        await expect(wall.getByText("Household album", { exact: true })).toHaveCount(0);
      } finally {
        await phone.close();
      }
    },
    { adminCredentials },
  );
});

test("keeps the gallery page and keyboard focus through membership changes and clamps when emptied @phone", async ({
  page,
  browser,
}) => {
  const phone = await adminPhone(browser);
  await isolatedHousehold(
    page,
    async (origin) => {
      try {
        await openLibrary(phone, origin);
        const jpeg = await syntheticSlide();
        await upload(
          phone,
          Array.from({ length: 9 }, () => jpeg),
        );
        await expect(button(phone, "Garden (9)")).toBeEnabled();
        await button(phone, "More photos").click();
        await button(phone, "Remove from album · Photo 9").press("Enter");
        const add = button(phone, "Add to album · Photo 9");
        await expect(add).toBeEnabled();
        await expect(add).toBeFocused();
        await add.press("Enter");
        await expect(button(phone, "Remove from album · Photo 9")).toBeFocused();
        await expect(button(phone, "Garden (9)")).toBeEnabled();
        await button(phone, "Refresh library").press("Enter");
        await expect(button(phone, "Remove from album · Photo 9")).toBeEnabled();
        await expect(button(phone, "Refresh library")).toBeFocused();
        await button(phone, "Delete photo · Photo 9").click();
        await button(phone, "Confirm").press("Enter");
        await expect(button(phone, "Garden (8)")).toBeEnabled();
        await expect(button(phone, "Delete photo · Photo 8")).toBeVisible();
        await expect(button(phone, "Previous photos")).toHaveCount(0);
        await expect(button(phone, "More photos")).toHaveCount(0);
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

test("a stale code tab cannot replace a working album approval @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await adminPhone(browser);
  const stale = await wall.context().newPage();
  await stale.addInitScript(() => {
    Object.defineProperty(window, "BroadcastChannel", { value: undefined });
  });
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await link(phone, wall, origin);
        await openLibrary(phone, origin);
        await upload(phone, [await syntheticSlide()]);
        await expect(button(phone, "Garden (1)")).toBeEnabled();
        await assign(phone);
        await stale.goto(origin + "/settings");
        const code = await phone.locator(".photo-code").innerText();

        for (const tab of [stale, wall]) {
          await button(tab, "Check for album").click();
          await tab.getByRole("textbox", { name: "Photo code" }).fill(code);
        }

        await wall.getByRole("checkbox", { name: "Keep offline copies for 15 minutes" }).click();
        await button(wall, "Approve album").click();
        await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(1);
        let attempts = 0;
        stale.on("request", (request) => {
          if (request.url().endsWith("/wall-photos/accept")) attempts++;
        });
        await button(stale, "Approve album").press("Enter");
        await expect(stale.getByText(/assignment or display changed/u)).toBeVisible();
        expect(attempts).toBe(0);
        await button(wall, "Check for album").click();
        await expect(wall.getByText(/Showing Garden when the screensaver/u)).toBeVisible();
        expect(await copies(wall)).toBe(1);
      } finally {
        await stale.close();
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

test("distinguishes equal albums in selection, assignment and deletion @phone", async ({
  page: wall,
  browser,
}) => {
  const phone = await adminPhone(browser);
  await isolatedHousehold(
    wall,
    async (origin) => {
      try {
        await link(phone, wall, origin);
        await openLibrary(phone, origin);
        await button(phone, "New album").click();
        await phone.getByRole("textbox", { name: "Album name" }).fill("Garden");
        await button(phone, "Create album").click();
        const choices = button(phone, /^Garden · [0-9a-f-]+ \(0\)$/u);
        await expect(choices).toHaveCount(2);
        const labels = await choices.allTextContents();
        expect(new Set(labels).size).toBe(2);

        for (const text of labels) {
          const name = text.replace(" (0)", "");
          await button(phone, text).click();
          await expect(phone.getByRole("heading", { name: "Walls for " + name })).toBeVisible();
          await expect(phone.getByRole("textbox", { name: "Album name" })).toHaveValue("Garden");
          await button(phone, /^Assign to Kitchen · /u).click();
          await expect(phone.getByText("Show " + name + " on Kitchen")).toBeVisible();
          await button(phone, "Cancel").click();
          await button(phone, "Delete album").click();
          await expect(phone.getByText("Delete " + name + " and stop")).toBeVisible();
          await button(phone, "Cancel").click();
        }
      } finally {
        await phone.close();
      }
    },
    { householdPhotos: true, adminCredentials },
  );
});

for (const stop of [true, false]) {
  test(
    (stop
      ? "Stop during a failed access check"
      : "A confirmed shutdown after a failed access check") +
      " removes offline photos despite an outstanding album read @phone",
    async ({ page: wall, browser }) => {
      const phone = await adminPhone(browser);
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      await isolatedHousehold(
        wall,
        async (origin) => {
          try {
            await startAlbum(phone, wall, origin, true);
            await expect.poll(() => copies(wall), { timeout: 10000 }).toBe(1);
            const prompts: string[] = [];
            wall.on("request", (request) => {
              const path = new URL(request.url()).pathname;

              if (path === "/api/admin" || path.startsWith("/api/admin/photos")) prompts.push(path);
            });
            await wall.route("**/api/admin/access", (route) => route.abort());
            await wall.reload();
            await expect(wall.getByText(/Couldn’t check library access/u)).toBeVisible();
            await expect(button(wall, "Stop album")).toBeEnabled();
            expect(await copies(wall)).toBe(1);

            await wall.route("**/wall-photos/album", async (route) => {
              const response = await route.fetch();
              expect(response.status()).toBe(200);
              held.resolve();
              await release.promise;
              await route.fulfill({ response });
            });

            if (!stop) {
              await wall.route("**/api/admin/access", async (route) => {
                await held.promise;
                await route.fulfill({ json: { mode: "protected" } });
              });
            }

            await wall.reload();
            await held.promise;
            await expect(button(wall, "Check for album")).toHaveCount(0);

            if (stop) {
              await expect(wall.getByText(/Couldn’t check library access/u)).toBeVisible();
              expect(await copies(wall)).toBe(1);
              await button(wall, "Stop album").press("Enter");
            } else {
              await expect(button(wall, "Forget photo access")).toBeEnabled();
              expect(await copies(wall)).toBe(0);
              expect(await copies(wall, "trust")).toBe(1);
              await button(wall, "Forget photo access").press("Enter");
            }

            await expect(
              wall.getByText("Household photos removed from this browser."),
            ).toBeVisible();
            expect(await copies(wall, "trust")).toBe(0);

            const reply = wall.waitForResponse(
              (response) =>
                response.url().endsWith("/wall-photos/album") && response.status() === 200,
            );

            release.resolve();
            expect(await (await reply).finished()).toBeNull();
            await wall.unroute("**/api/admin/access");
            await wall.reload();
            await expect(button(wall, "Check for album")).toBeEnabled();
            expect(await copies(wall, "trust")).toBe(0);
            expect(await copies(wall)).toBe(0);
            expect(prompts).toEqual([]);
          } finally {
            release.resolve();
            await phone.close();
          }
        },
        { householdPhotos: true, adminCredentials },
      );
    },
  );
}
