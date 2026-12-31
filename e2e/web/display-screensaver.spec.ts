import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { test } from "../support/isolated-household.ts";

function settings(page: Page) {
  const panel = page.getByRole("region", { name: "Photo screensaver" });

  return {
    panel,
    toggle: panel.getByRole("checkbox", { name: "Enable demo slideshow" }),
    idle: panel.getByRole("textbox", { name: "Start after (seconds)" }),
    slide: panel.getByRole("textbox", { name: "Change every (seconds)" }),
    save: panel.getByRole("button", { name: "Save screensaver" }),
  };
}

async function displayUrl(page: Page) {
  const display = page.getByRole("region", { name: "Display", exact: true });
  const id = await display.getByText(/^[0-9a-f-]{36}$/u).innerText();

  return `/api/displays/${id}`;
}

async function instrumentIdleDeadlines(page: Page, slideMs?: number) {
  await page.addInitScript((slideMs) => {
    document.addEventListener(
      "readystatechange",
      () => {
        const browser: Window = window;
        const schedule = browser.setTimeout.bind(browser);
        let idleDeadlines = 0;

        browser.setTimeout = (callback, delay, ...args) => {
          const timer = schedule(callback, delay, ...args);

          if (delay !== undefined && delay >= 119_000 && delay <= 120_000)
            document.documentElement.dataset["e2ePhotoIdleDeadlines"] = String(++idleDeadlines);

          if (slideMs !== undefined && delay === slideMs)
            document.documentElement.dataset["e2ePhotoSlideDeadline"] = "";

          return timer;
        };
      },
      { once: true },
    );
  }, slideMs);
}

test("reviews live per-display settings before saving a pending change", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await page.goto(`${origin}/settings`);
  const form = settings(page);
  await expect(form.toggle).toBeEnabled();
  await expect(form.toggle).not.toBeChecked();
  await expect(form.idle).toHaveValue("300");
  await expect(form.slide).toHaveValue("30");

  const discard = form.panel.getByRole("button", { name: "Discard changes" });
  await expect(discard).toBeDisabled();
  await page.evaluate(() => document.fonts.ready);
  const height = () => form.panel.evaluate((card) => card.getBoundingClientRect().height);
  const cleanHeight = await height();

  await form.toggle.tap();
  await expect(discard).toBeEnabled();
  expect(await height()).toBe(cleanHeight);
  await form.idle.fill("");
  await expect(form.idle).toHaveAttribute("aria-invalid", "true");
  await expect(
    form.panel.getByText("Enter a whole number from 120 to 3600 seconds."),
  ).toBeVisible();
  await expect(form.panel.getByText("120–3600 seconds", { exact: true })).toBeVisible();
  await expect(form.save).toBeDisabled();
  await form.idle.fill("120");
  await form.slide.fill("10");

  const endpoint = `${origin}${await displayUrl(page)}/screensaver`;
  await expect(
    await request.put(endpoint, {
      data: { version: 0, enabled: false, idleSeconds: 600, slideSeconds: 60 },
    }),
  ).toBeOK();

  await expect(form.panel.getByRole("alert").filter({ hasText: /./u })).toContainText(
    "starts after 600 seconds",
  );
  await expect(form.idle).toHaveValue("120");
  await expect(form.save).toBeDisabled();
  await form.panel.getByRole("button", { name: "Keep my changes" }).tap();
  await expect(form.save).toBeFocused();
  await form.idle.fill("119");
  await form.idle.press("Enter");
  await expect(form.idle).toHaveValue("120");
  await expect(form.save).toHaveJSProperty("disabled", true);
  await expect(form.save).not.toBeFocused();
  await expect(form.toggle).toBeChecked();
  await expect
    .poll(async () => (await request.get(endpoint)).json())
    .toMatchObject({
      version: 2,
      enabled: true,
      idleSeconds: 120,
      slideSeconds: 10,
    });

  await form.slide.fill("20");
  await discard.tap();
  await expect(discard).toBeDisabled();
  await expect(form.save).toHaveJSProperty("disabled", true);
  await expect(form.save).not.toBeFocused();
  await expect(form.slide).toHaveValue("10");
});

test("stacks the two timings when a label would wrap beside the other", async ({
  page,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${origin}/settings?density=wall`);
  const form = settings(page);
  await expect(form.toggle).toBeEnabled();

  const tops = async () => [
    (await form.idle.boundingBox())?.y ?? 0,
    (await form.slide.boundingBox())?.y ?? 0,
  ];

  for (const [size, stacked] of [
    ["22px", false],
    ["28px", true],
  ] as const) {
    await form.panel.evaluate((node, value) => {
      node.style.setProperty("--fd-ui-text-body", value);
    }, size);

    const [idle = 0, slide = 0] = await tops();

    const label = await form.panel
      .getByText("Change every (seconds)", { exact: true })
      .evaluate((node) => {
        const range = document.createRange();

        range.selectNodeContents(node);

        return range.getBoundingClientRect().height;
      });

    expect(label).toBeLessThan(Number.parseInt(size, 10) * 1.6);

    if (stacked) expect(slide).toBeGreaterThan(idle + 80);
    else expect(slide).toBeCloseTo(idle, 0);
  }
});

test("keeps the number buttons under the phone navigation bar", async ({
  page,
  emptyHousehold: origin,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/settings`);
  const form = settings(page);
  await expect(form.toggle).toBeEnabled();
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const bar = (await navigation.boundingBox())!;
  const middle = bar.y + bar.height / 2;

  for (const name of ["Decrease Start after (seconds)", "Increase Start after (seconds)"]) {
    const button = form.panel.getByRole("button", { name });
    await button.evaluate((node, middle) => {
      const { top, height } = node.getBoundingClientRect();
      scrollBy({ top: top + height / 2 - middle, behavior: "instant" });
    }, middle);
    const box = (await button.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - middle)).toBeLessThan(2);

    const reached = await navigation.evaluateHandle((bar) => {
      const { promise, resolve } = Promise.withResolvers<boolean>();

      const keep = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        resolve(event.target instanceof Node && bar.contains(event.target));
      };

      document.addEventListener("click", keep, { capture: true, once: true });

      return { promise };
    });

    await page.touchscreen.tap(box.x + box.width / 2, middle);
    expect(await reached.evaluate(({ promise }) => promise)).toBe(true);
  }

  await expect(form.idle).toHaveValue("300");
});

test("rotates local wall images and uses the first touch or key only to wake", async ({
  page,
  request,
  browserName,
  emptyHousehold: origin,
}) => {
  const now = Date.parse("2026-12-12T18:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await keepHouseholdChangesAlive(page);
  await page.goto(`${origin}/settings`);
  const display = origin + (await displayUrl(page));
  await expect(
    await request.put(`${display}/screensaver`, {
      data: { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 10 },
    }),
  ).toBeOK();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await instrumentIdleDeadlines(page, 10_000);

  const wall = `${origin}/tasks?density=wall`;
  await page.goto(wall);
  const region = page.getByRole("region", { name: "Photo screensaver" });
  const heading = page.getByRole("heading", { name: "Tasks", level: 1 });

  const deadline = (value: string) =>
    expect(page.locator("html")).toHaveAttribute("data-e2e-photo-idle-deadlines", value);

  await expect(heading).toBeVisible();

  const calendarLink = page.getByRole("link", { name: "Calendar" });
  const calendar = await calendarLink.boundingBox();

  expect(calendar).not.toBeNull();
  await page.keyboard.press("Tab");
  await calendarLink.focus();
  await deadline("1");
  await page.clock.runFor(119_000);
  await expect(region).toBeHidden();
  await page.clock.runFor(2_000);
  const first = region.getByRole("img", { name: "A still lake beneath pink dawn light" });
  const wake = region.getByRole("button", { name: "Wake display" });
  await expect(first).toBeVisible();
  expect(new URL((await first.getAttribute("src")) ?? "", page.url()).origin).toBe(
    new URL(page.url()).origin,
  );
  await expect(wake).toBeFocused();
  await expect(wake).toHaveCSS("outline-style", "none");
  await expect(wake.getByText("Wake display")).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  await expect(wake.getByText("Wake display")).toHaveCSS("outline-width", "2px");
  await expect(wake.getByText("Wake display")).toHaveCSS(
    "box-shadow",
    "rgb(23, 29, 33) 0px 0px 0px 4px",
  );
  await expect(page.locator("html")).toHaveAttribute("data-e2e-photo-slide-deadline", "");
  await page.clock.runFor(11_000);
  await expect(region.getByRole("img", { name: /desert hills/u })).toBeVisible();

  await wake.tap({ position: { x: (calendar?.x ?? 0) + 5, y: (calendar?.y ?? 0) + 5 } });
  await expect(region).toBeHidden();
  await expect(heading).toBeVisible();
  await expect(page).toHaveURL(wall);
  await expect(calendarLink).toBeFocused();
  await deadline("2");
  await page.clock.runFor(121_000);
  await expect(wake).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(region).toBeHidden();
  await expect(heading).toBeVisible();
  await expect(page).toHaveURL(wall);
  await expect(calendarLink).toBeFocused();

  await calendarLink.evaluate((link) => {
    link.addEventListener("click", () => {
      link.dataset["activations"] = String(Number(link.dataset["activations"] ?? 0) + 1);
    });
  });

  await deadline("3");
  await page.clock.runFor(121_000);
  await expect(wake).toBeFocused();

  const disable = async () => {
    await expect(
      await request.put(`${display}/screensaver`, {
        data: { version: 1, enabled: false, idleSeconds: 120, slideSeconds: 10 },
      }),
    ).toBeOK();
    await expect(region).toBeHidden();
  };

  if (browserName === "webkit") {
    await page.keyboard.down("Enter");
    await disable();
    await expect(calendarLink).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(calendarLink).not.toHaveAttribute("data-activations", /.+/u);
    await expect(page).toHaveURL(wall);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${origin}/calendar?density=wall`);
    await expect(calendarLink).toHaveAttribute("data-activations", "1");
  }

  if (browserName === "chromium") {
    if (!calendar) throw new Error("Expected a visible Calendar link");
    const point = { x: calendar.x + calendar.width / 2, y: calendar.y + calendar.height / 2 };
    const input = await page.context().newCDPSession(page);

    const down = () =>
      input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });

    try {
      await down();
      await input.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await expect(wake).toBeVisible();
      await down();
      await disable();
      await expect(calendarLink).toBeVisible();
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.clock.runFor(500);
      await expect(page).toHaveURL(wall);
      await expect(calendarLink).not.toHaveAttribute("data-activations", /.+/u);
      await page.touchscreen.tap(point.x, point.y);
      await expect(page).toHaveURL(`${origin}/calendar?density=wall`);
      await expect(calendarLink).toHaveAttribute("data-activations", "1");
    } finally {
      await input.detach();
    }
  }
});

async function configurePrivateDisplay(page: Page, request: APIRequestContext, origin: string) {
  const now = Date.parse("2026-12-12T18:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await instrumentIdleDeadlines(page);
  await page.goto(`${origin}/settings`);
  const endpoint = `${origin}${await displayUrl(page)}/screensaver`;

  const configured = await request.put(endpoint, {
    data: { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 30 },
  });

  await expect(configured).toBeOK();

  const { id, version } = await configured.json();

  return { now, endpoint, id, version };
}

const saveSelection = (panel: ReturnType<Page["getByRole"]>) =>
  panel.getByRole("button", { name: /Save photos here|Replace saved photos/u }).click();

async function privatePhotoFixture(page: Page, info: TestInfo, origin: string) {
  const outgoingWrites: string[] = [];
  const outgoingMediaUrls: string[] = [];
  page.on("request", (entry) => {
    if (entry.method() !== "GET") outgoingWrites.push(entry.url());

    if (/synthetic-private|^(?:blob:|data:)/u.test(entry.url()))
      outgoingMediaUrls.push(entry.url());
  });

  await page.reload();
  const panel = page.getByRole("region", { name: "Private photos on this browser" });
  const choose = panel.getByRole("button", { name: "Choose private photos" });
  const approve = panel.getByRole("button", { name: "Approve playback on this browser" });
  const remove = panel.getByRole("button", { name: "Remove private photos from this browser" });
  const privatePhoto = page.getByRole("img", { name: "Private photo", exact: true });
  const bundled = page.getByRole("img", { name: /still lake|desert hills|winding path/u });
  const wall = `${origin}/tasks?density=wall`;
  const wake = page.getByRole("button", { name: "Wake display" });

  const path = info.outputPath("synthetic-private.jpg");

  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 1200;
    const paint = canvas.getContext("2d");

    if (paint === null) throw new Error("Canvas unavailable");
    paint.fillStyle = "purple";
    paint.fillRect(0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg"));

    if (blob === null) throw new Error("Couldn’t make synthetic photo");

    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, Buffer.from(bytes));

  const select = async () => {
    await expect(choose).toBeEnabled();
    const picker = page.waitForEvent("filechooser");
    await choose.click();
    await (await picker).setFiles(path);
    await saveSelection(panel);
    await expect(approve).toBeEnabled();
  };

  const goIdle = async () => {
    await page.goto(wall);
    await expect(page.locator("html")).toHaveAttribute("data-e2e-photo-idle-deadlines", "1");
    await page.clock.runFor(121_000);
    await expect(wake).toBeFocused();
  };

  const recheck = () => page.evaluate(() => window.dispatchEvent(new Event("online")));

  const localPhotos = () =>
    page.evaluate(
      () =>
        new Promise<{ approval?: number | null; selection?: string }>((resolve, reject) => {
          const open = indexedDB.open("fridgedoor-private-photos");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const database = open.result;
            const transaction = database.transaction("screensaver");
            const stored = transaction.objectStore("screensaver").get("photos");
            transaction.oncomplete = () => {
              database.close();
              resolve({
                approval: stored.result?.approvedVersion,
                selection: stored.result?.selection,
              });
            };

            transaction.onabort = () => {
              database.close();
              reject(transaction.error);
            };
          };
        }),
    );

  const localApproval = async () => (await localPhotos()).approval;
  const localSelection = async () => (await localPhotos()).selection;

  return {
    panel,
    choose,
    approve,
    remove,
    privatePhoto,
    bundled,
    path,
    select,
    goIdle,
    recheck,
    localApproval,
    localSelection,
    outgoingWrites,
    outgoingMediaUrls,
  };
}

test("keeps private playback local and falls back on stale permission, revocation and eviction", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { now, endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  let allowed = true;
  let reportedVersion = version;
  let holdNext: PromiseWithResolvers<void> | null = null;
  let held = false;
  let failChecks = false;
  const heldImportCheck = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<void>();
  const staleReply = Promise.withResolvers<void>();

  await context.route(`${endpoint}/capability`, async (route) => {
    if (failChecks) {
      await route.abort();

      return;
    }

    const privatePhotosAllowed = allowed;
    const reported = reportedVersion;
    const pending = holdNext;

    if (pending !== heldImportCheck) holdNext = null;

    if (pending !== null) {
      held = true;
      await pending.promise;
    }

    try {
      await route.fulfill({
        headers: { "Cache-Control": "no-store" },
        json: { id, version: reported, enabled: true, privatePhotosAllowed },
      });
    } catch (error) {
      if (pending === null) throw error;
    } finally {
      if (pending === delayed) staleReply.resolve();
    }
  });

  await keepHouseholdChangesAlive(page);

  const {
    panel,
    choose,
    approve,
    privatePhoto,
    bundled,
    path,
    goIdle,
    recheck,
    localApproval,
    outgoingWrites,
    outgoingMediaUrls,
  } = await privatePhotoFixture(page, info, origin);

  const firstPicker = page.waitForEvent("filechooser");
  await expect(choose).toBeEnabled();
  await choose.press("Enter");
  const firstSelection = await firstPicker;
  holdNext = heldImportCheck;

  try {
    await firstSelection.setFiles(path);
    await expect.poll(() => held).toBe(true);
    await expect(panel).toBeVisible();
    await expect(choose).toBeFocused();
    await expect(choose).toBeDisabled();
    holdNext = null;
    await recheck();
    await saveSelection(panel);
    await expect(approve).toBeEnabled();
  } finally {
    heldImportCheck.resolve();
  }

  await expect(panel.getByRole("status")).toContainText("Approve playback");
  await expect(panel).not.toContainText("synthetic-private.jpg");
  await goIdle();
  await expect(bundled).toBeVisible();
  await expect(privatePhoto).toBeHidden();

  await page.goto(`${origin}/settings`);
  await approve.click();
  await expect(panel.getByRole("status")).toContainText("playback is approved");
  await approve.press("Space");
  await expect(panel.getByRole("alert")).toBeHidden();
  await goIdle();
  await expect(privatePhoto).toBeVisible();
  await expect(privatePhoto).toHaveAttribute("width", "1600");
  await expect(privatePhoto).not.toHaveAttribute("src");
  await expect(bundled).toBeHidden();

  failChecks = true;
  const failure = page.waitForEvent("requestfailed", (req) => req.url().endsWith("/capability"));
  await recheck();
  await failure;
  await expect(privatePhoto).toBeHidden();
  await expect(bundled).toBeVisible();
  expect(await localApproval()).toBe(version);
  failChecks = false;
  await page.clock.runFor(11_000);
  await expect(privatePhoto).toBeVisible();

  held = false;
  holdNext = delayed;

  try {
    await recheck();
    await expect.poll(() => held).toBe(true);
    await expect(privatePhoto).toBeHidden();

    allowed = false;
    const denied = page.waitForResponse((response) => response.url().endsWith("/capability"));
    await recheck();
    await denied;
    await expect.poll(localApproval).toBeNull();
    await expect(bundled).toBeVisible();
  } finally {
    delayed.resolve();
  }

  await staleReply.promise;
  await expect(privatePhoto).toBeHidden();
  await expect(bundled).toBeVisible();
  expect(await localApproval()).toBeNull();

  await page.goto(`${origin}/settings`);
  allowed = true;
  await recheck();
  await expect(approve).toBeEnabled();
  await expect(panel.getByRole("status")).toContainText("Approve playback");
  await approve.click();
  await expect(panel.getByRole("status")).toContainText("playback is approved");
  reportedVersion = version + 1;
  await goIdle();
  await expect.poll(localApproval).toBeNull();
  await expect(bundled).toBeVisible();
  await expect(privatePhoto).toBeHidden();

  reportedVersion = version;
  await page.goto(`${origin}/settings`);
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(panel.getByRole("status")).toContainText("playback is approved");
  await goIdle();
  await expect(privatePhoto).toBeVisible();

  const heldWakeCheck = Promise.withResolvers<void>();
  held = false;
  holdNext = heldWakeCheck;

  try {
    await page.clock.setSystemTime(now + 3_600_000);
    await page.clock.runFor(50);
    await expect.poll(() => held).toBe(true);
    await expect(privatePhoto).toBeHidden();
    await expect(bundled).toBeVisible();
  } finally {
    heldWakeCheck.resolve();
  }

  await expect(privatePhoto).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const deletion = indexedDB.deleteDatabase("fridgedoor-private-photos");
        deletion.onsuccess = () => resolve();
        deletion.onerror = () => reject(deletion.error);
      }),
  );
  await page.clock.runFor(11_000);
  await expect(privatePhoto).toBeHidden();
  await expect(bundled).toBeVisible();
  await expect(page.locator(".private-photo-slide")).toHaveAttribute("width", "0");

  expect(outgoingWrites).toEqual([]);
  expect(outgoingMediaUrls).toEqual([]);
});

test("removes private photos offline and requires fresh approval after replacement or a revision change", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  let reportedVersion = version;

  await context.route(`${endpoint}/capability`, (route) =>
    route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { id, version: reportedVersion, enabled: true, privatePhotosAllowed: true },
    }),
  );

  const {
    panel,
    choose,
    approve,
    remove,
    path,
    select,
    recheck,
    localApproval,
    localSelection,
    outgoingWrites,
    outgoingMediaUrls,
  } = await privatePhotoFixture(page, info, origin);

  await select();
  await context.setOffline(true);

  try {
    await expect(approve).toBeDisabled();
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect(panel.getByRole("status")).toContainText("removed from this browser");
  } finally {
    await context.setOffline(false);
  }

  await expect(choose).toBeEnabled();
  await expect(approve).toBeDisabled();
  await select();

  const peer = await context.newPage();

  try {
    await peer.goto(`${origin}/settings`);
    await page.bringToFront();
    await recheck();
    await expect(choose).toBeEnabled();
    const oldPicker = page.waitForEvent("filechooser");
    await choose.click();
    const oldSelection = await oldPicker;
    await peer.bringToFront();
    const peerPanel = peer.getByRole("region", { name: "Private photos on this browser" });

    const peerRemove = peerPanel.getByRole("button", {
      name: "Remove private photos from this browser",
    });

    await peerRemove.click();
    await peer.getByRole("navigation").getByRole("link", { name: "Today" }).click();
    await expect(peerPanel).toHaveCount(0);
    await expect.poll(localApproval).toBeUndefined();
    await page.bringToFront();
    await oldSelection.setFiles(path);
    await expect(panel.getByRole("alert")).toContainText("No new copy.");
    await expect(panel.getByRole("status")).toContainText("Couldn’t save these photos");
    expect(await localApproval()).toBeUndefined();
  } finally {
    await peer.close();
  }

  const detailed = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1600;
    const paint = canvas.getContext("2d");

    if (paint === null) throw new Error("Canvas unavailable");

    const pixels = paint.createImageData(canvas.width, canvas.height);
    let noise = 1;

    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      noise = Math.imul(noise, 1664525) + 1013904223;
      pixels.data[offset] = (noise >>> 24) & 255;
      pixels.data[offset + 1] = (noise >>> 16) & 255;
      pixels.data[offset + 2] = (noise >>> 8) & 255;
      pixels.data[offset + 3] = 255;
    }

    paint.putImageData(pixels, 0, 0);

    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
  });

  if (detailed === undefined) throw new Error("Couldn’t make detailed synthetic JPEG");

  const detailedBytes = Buffer.from(detailed, "base64");
  expect(detailedBytes.byteLength).toBeGreaterThan(512 * 1024);
  const detailedPicker = page.waitForEvent("filechooser");
  await expect(choose).toBeEnabled();
  await choose.click();
  const detailPath = info.outputPath("synthetic-private-detail.jpg");
  await writeFile(detailPath, detailedBytes);
  await (await detailedPicker).setFiles(detailPath);
  await saveSelection(panel);
  await expect(approve).toBeEnabled();
  expect(await localApproval()).toBeNull();

  const other = await context.newPage();

  try {
    await other.goto(`${origin}/settings`);
    const remote = other.getByRole("region", { name: "Private photos on this browser" });
    const replace = remote.getByRole("button", { name: "Choose private photos" });
    const peerApprove = remote.getByRole("button", { name: "Approve playback on this browser" });

    const replacement = async () => {
      const previous = await localSelection();
      await expect(replace).toBeEnabled();
      const picked = other.waitForEvent("filechooser");
      await replace.click();
      await (await picked).setFiles(path);
      await saveSelection(remote);
      await expect.poll(localSelection).not.toBe(previous);
      await expect(peerApprove).toBeEnabled();
      await page.bringToFront();
      await recheck();
      await expect(approve).toBeEnabled();
    };

    await page.bringToFront();
    await expect(approve).toBeEnabled();
    await approve.focus();
    await page.keyboard.down("Space");
    await replacement();
    await expect(approve).toBeFocused();
    await page.keyboard.up("Space");
    await expect(panel.getByRole("alert")).toContainText("Review the photos");
    expect(await localApproval()).toBeNull();
    await expect(approve).toBeEnabled();
    await approve.press("Space");
    await expect.poll(localApproval).toBe(reportedVersion);
    await replacement();
    await approve.scrollIntoViewIfNeeded();
    const bounds = await approve.boundingBox();

    if (bounds === null) throw new Error("No approval button");

    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    reportedVersion += 1;
    await recheck();
    await expect(approve).toBeEnabled();
    await page.mouse.up();
    await expect(panel.getByRole("alert")).toContainText("Review the photos");
    expect(await localApproval()).toBeNull();
    await approve.click();
    await expect.poll(localApproval).toBe(reportedVersion);
  } finally {
    await other.close();
  }

  expect(outgoingWrites).toEqual([]);
  expect(outgoingMediaUrls).toEqual([]);
});

test("changes private photos only for real, single presses on a button outside a permission check", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  let hold: PromiseWithResolvers<void> | null = null;
  let held = false;

  await context.route(`${endpoint}/capability`, async (route) => {
    if (hold !== null) {
      held = true;
      await hold.promise;
    }

    await route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { id, version, enabled: true, privatePhotosAllowed: true },
    });
  });

  await keepHouseholdChangesAlive(page);

  const { approve, remove, select, recheck, localApproval } = await privatePhotoFixture(
    page,
    info,
    origin,
  );

  const stillUnapproved = async () => {
    await page.waitForTimeout(500);
    expect(await localApproval()).toBeNull();
    await expect(approve).toBeEnabled();
  };

  const checking = async (start: () => PromiseLike<void>) => {
    held = false;
    hold = Promise.withResolvers<void>();
    await start();
    await expect.poll(() => held).toBe(true);
    await expect(approve).toBeDisabled();
  };

  const answer = () => {
    hold?.resolve();
    hold = null;
  };

  await select();

  await approve.evaluate((button: HTMLElement) => button.click());
  await stillUnapproved();
  await remove.evaluate((button: HTMLElement) => button.click());
  await stillUnapproved();

  await checking(async () => {
    await recheck();
  });
  await approve.focus();
  await page.keyboard.down("Enter");
  answer();
  await expect(approve).toBeEnabled();
  await page.keyboard.down("Enter");
  await stillUnapproved();
  await page.keyboard.up("Enter");

  await checking(() => page.clock.runFor(11_000));
  await approve.press("Enter");
  await approve.press("Space");
  await approve.click({ force: true });
  answer();
  await stillUnapproved();

  await page.addStyleTag({ content: "[data-private-photo-action] { padding-block: 2rem }" });

  for (const button of [approve, remove]) {
    await button.locator("..").click({ position: { x: 8, y: 8 } });
    await stillUnapproved();
  }

  await approve.click();
  await expect.poll(localApproval).toBe(version);
});

test("removes approved photos when Settings opens during a stalled check or a disconnect", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  const capability = `${endpoint}/capability`;

  await context.route(capability, (route) =>
    route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { id, version, enabled: true, privatePhotosAllowed: true },
    }),
  );

  await keepHouseholdChangesAlive(page);

  const {
    panel,
    choose,
    approve,
    remove,
    privatePhoto,
    bundled,
    select,
    goIdle,
    localApproval,
    outgoingWrites,
    outgoingMediaUrls,
  } = await privatePhotoFixture(page, info, origin);

  const storeApproved = async () => {
    await select();
    await approve.click();
    await expect.poll(localApproval).toBe(version);
  };

  const settingsLink = page.getByRole("navigation").getByRole("link", { name: "Settings" });

  const removeAndCheck = async () => {
    await expect(remove).toBeEnabled();
    await expect(choose).toBeDisabled();
    await expect(approve).toBeDisabled();
    await remove.click();
    await expect.poll(localApproval).toBeUndefined();
    await expect(panel.getByRole("status")).toContainText("removed from this browser");
  };

  await storeApproved();
  await page.goto(`${origin}/lists`);
  const pending = Promise.withResolvers<void>();

  await page.route(capability, async (route) => {
    await pending.promise;
    await route.fallback();
  });

  try {
    const checking = page.waitForRequest(capability);
    await settingsLink.click();
    await checking;
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    await removeAndCheck();
  } finally {
    pending.resolve();
  }

  await expect(choose).toBeEnabled();
  await expect(approve).toBeDisabled();
  await page.unroute(capability);
  expect(await localApproval()).toBeUndefined();
  await goIdle();
  await expect(bundled).toBeVisible();
  await expect(privatePhoto).toBeHidden();

  for (const offline of [false, true]) {
    await page.goto(`${origin}/settings`);
    await storeApproved();
    await page.route("**/api/changes", (route) => route.abort());
    await page.goto(`${origin}/lists`);
    await expect(page.getByText("Reconnecting to the household…")).toBeVisible();
    await page.route("**/api/**", (route) => route.abort());

    try {
      if (offline) {
        await context.setOffline(true);
        await expect(page.getByText("Offline. Your drafts are still here.")).toBeVisible();
      }

      await settingsLink.click();
      await removeAndCheck();
    } finally {
      await context.setOffline(false);
      await page.unroute("**/api/**");
      await page.unroute("**/api/changes");
    }
  }

  expect(outgoingWrites).toEqual([]);
  expect(outgoingMediaUrls).toEqual([]);
});

test("reviews a whole exported album locally before replacing, approving and removing it @phone", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  let allowed = true;
  await context.route(`${endpoint}/capability`, (route) =>
    route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { id, version, enabled: true, privatePhotosAllowed: allowed },
    }),
  );

  await keepHouseholdChangesAlive(page);

  const {
    panel,
    approve,
    remove,
    select,
    recheck,
    path,
    localApproval,
    localSelection,
    goIdle,
    privatePhoto,
    outgoingWrites,
    outgoingMediaUrls,
  } = await privatePhotoFixture(page, info, origin);

  const folder = panel.getByRole("button", { name: "Choose album folder" });
  const review = panel.getByRole("group", { name: "Review selected photos" });

  const pick = async (directory: string) => {
    await expect(folder).toBeEnabled();
    const picked = page.waitForEvent("filechooser");
    await folder.press("Enter");
    await (await picked).setFiles(directory);
  };

  await select();
  await approve.click();
  await expect.poll(localApproval).toBe(version);
  const original = await localSelection();
  const album = info.outputPath("synthetic-private-album");
  await mkdir(album);

  const patterns = await page.evaluate(() =>
    Array.from({ length: 8 }, (_, index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 240 + index;
      canvas.height = 160;
      const paint = canvas.getContext("2d");

      if (paint === null) throw new Error("Canvas unavailable");
      paint.fillStyle = "hsl(" + index * 45 + ",55%,33%)";
      paint.fillRect(0, 0, canvas.width, canvas.height);
      paint.fillStyle = "hsl(" + (index * 45 + 80) + ",75%,75%)";
      paint.beginPath();
      paint.arc(45 + index * 20, 80, 48, 0, Math.PI * 2);
      paint.fill();

      return canvas.toDataURL("image/jpeg").split(",")[1];
    }),
  );

  for (const [index, pattern] of patterns.entries()) {
    if (!pattern) throw new Error("Missing synthetic slide");
    await writeFile(
      info.outputPath("synthetic-private-album", index + ".jpg"),
      Buffer.from(pattern, "base64"),
    );
  }

  await pick(album);
  await expect(review.getByRole("img")).toHaveCount(8);
  await expect(panel).not.toContainText("synthetic-private");
  await expect(approve).toBeDisabled();
  expect(await localSelection()).toBe(original);
  await panel.getByRole("button", { name: "Cancel import" }).press("Enter");
  await expect(review).toBeHidden();
  expect(await localApproval()).toBe(version);

  const large = info.outputPath("synthetic-large");
  await mkdir(large);
  await Promise.all(
    Array.from({ length: 201 }, (_, index) =>
      writeFile(info.outputPath("synthetic-large", index + ".jpg"), "synthetic"),
    ),
  );
  await pick(large);
  await expect(panel.getByRole("alert")).toContainText("No new copy.");
  await expect(panel.getByRole("status")).toContainText("Choose up to 200 JPEGs");
  await expect(review).toBeHidden();
  expect(await localSelection()).toBe(original);
  expect(await localApproval()).toBe(version);

  const mixed = info.outputPath("synthetic-mixed");
  await mkdir(mixed);
  await copyFile(path, info.outputPath("synthetic-mixed", "okay.jpg"));
  await writeFile(info.outputPath("synthetic-mixed", "unsupported.heic"), "synthetic");
  await pick(mixed);
  await expect(panel.getByRole("alert")).toContainText("No new copy.");
  await expect(panel.getByRole("status")).toContainText("Export HEIC");
  await expect(review).toBeHidden();
  expect(await localSelection()).toBe(original);
  expect(await localApproval()).toBe(version);

  await pick(album);
  await expect(review.getByRole("img")).toHaveCount(8);
  await panel.getByRole("button", { name: "Replace saved photos" }).press("Enter");
  await expect(approve).toBeEnabled();
  await expect(approve).toBeFocused();
  expect(await localSelection()).not.toBe(original);
  expect(await localApproval()).toBeNull();
  await approve.press("Space");
  await expect.poll(localApproval).toBe(version);

  const stored = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const db = indexedDB.open("fridgedoor-private-photos");
          db.onerror = () => reject(db.error);
          db.onsuccess = () => {
            const store = db.result.transaction("screensaver").objectStore("screensaver");
            const metadata = store.get("photos");
            const keys = store.getAllKeys();
            store.transaction.oncomplete = () => {
              db.result.close();
              resolve({
                count: metadata.result?.count ?? 0,
                inline: metadata.result?.photos !== undefined,
                slides: keys.result.filter(Array.isArray).length,
              });
            };

            store.transaction.onabort = () => reject(store.transaction.error);
          };
        }),
    );

  expect(await stored()).toEqual({ count: 8, inline: false, slides: 8 });
  await goIdle();
  await expect(privatePhoto).toBeVisible();
  const first = await privatePhoto.getAttribute("width");
  const seen = new Set([first]);

  for (let step = 1; step <= 8; step++) {
    await page.clock.runFor(30_000);
    await recheck();
    await expect(privatePhoto).toBeVisible();

    if (step === 8) expect(await privatePhoto.getAttribute("width")).toBe(first);
    else seen.add(await privatePhoto.getAttribute("width"));
  }

  expect(seen.size).toBe(8);

  await page.goto(`${origin}/settings`);
  await pick(album);
  await expect(review.getByRole("img")).toHaveCount(8);
  allowed = false;
  await recheck();
  await expect(review).toBeHidden();
  await expect(panel.locator("canvas")).toHaveCount(0);
  await expect.poll(localApproval).toBeNull();
  await remove.click();
  await expect.poll(stored).toEqual({ count: 0, inline: false, slides: 0 });
  expect(outgoingWrites).toEqual([]);
  expect(outgoingMediaUrls).toEqual([]);
});

test("plays a legacy collection and rolls back a failed album replacement @wall", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  await context.route(`${endpoint}/capability`, (route) =>
    route.fulfill({ json: { id, version, enabled: true, privatePhotosAllowed: true } }),
  );
  await keepHouseholdChangesAlive(page);

  const { panel, choose, privatePhoto, path, localApproval, localSelection, goIdle } =
    await privatePhotoFixture(page, info, origin);

  await page.goto(`${origin}/api/health`);
  await page.evaluate(
    async ({ id, version }) => {
      const canvas = document.createElement("canvas");

      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg"),
      );

      if (!jpeg) throw new Error("Missing synthetic JPEG");
      const bytes = await jpeg.arrayBuffer();
      const name = "fridgedoor-private-photos";
      await new Promise<void>((resolve, reject) => {
        const deletion = indexedDB.deleteDatabase(name);
        deletion.onerror = () => reject(deletion.error);
        deletion.onsuccess = () => {
          const open = indexedDB.open(name, 1);
          open.onerror = () => reject(open.error);
          open.onupgradeneeded = () => {
            const store = open.result.createObjectStore("screensaver");
            store.put(
              { displayId: id, selection: "legacy", approvedVersion: version, photos: [bytes] },
              "photos",
            );
            store.put("legacy", "revision");
          };

          open.onsuccess = () => {
            open.result.close();
            resolve();
          };
        };
      });
    },
    { id, version },
  );
  await goIdle();
  await expect(privatePhoto).toBeVisible();
  await expect(privatePhoto).toHaveAttribute("width", "300");
  await page.goto(`${origin}/settings`);
  await expect(choose).toBeEnabled();
  const picker = page.waitForEvent("filechooser");
  await choose.click();
  await (await picker).setFiles(path);
  await expect(panel.getByRole("img", { name: "Selected photo 1" })).toBeVisible();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "screensaver" && key === "photos")
        throw new DOMException("Synthetic quota", "QuotaExceededError");

      return put.call(this, value, key);
    };
  });
  await saveSelection(panel);
  await expect(panel.getByRole("alert")).toContainText("No new copy.");
  await expect(panel.getByRole("status")).toContainText("Check browser storage");
  expect(await localSelection()).toBe("legacy");
  expect(await localApproval()).toBe(version);
  await goIdle();
  await expect(privatePhoto).toHaveAttribute("width", "300");
});

test("imports selected JPEGs on this browser without a directory picker @phone", async ({
  page,
  request,
  context,
  emptyHousehold: origin,
}, info) => {
  const { endpoint, id, version } = await configurePrivateDisplay(page, request, origin);
  await context.route(`${endpoint}/capability`, (route) =>
    route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { id, version, enabled: true, privatePhotosAllowed: true },
    }),
  );
  await page.addInitScript(() => {
    Reflect.deleteProperty(HTMLInputElement.prototype, "webkitdirectory");
  });
  await keepHouseholdChangesAlive(page);

  const {
    panel,
    choose,
    approve,
    path,
    localSelection,
    localApproval,
    outgoingWrites,
    goIdle,
    privatePhoto,
  } = await privatePhotoFixture(page, info, origin);

  await expect(choose).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Choose album folder" })).toHaveCount(0);
  await expect(
    panel.getByRole("heading", { name: "Private photos on this browser", level: 3 }),
  ).toBeVisible();
  await expect(panel).toContainText("this browser only");
  const second = info.outputPath("synthetic-private-second.jpg");
  await copyFile(path, second);
  const picked = page.waitForEvent("filechooser");
  await choose.press("Enter");
  const input = await picked;
  expect(input.isMultiple()).toBe(true);
  await input.setFiles([path, second]);
  await expect(
    panel.getByRole("group", { name: "Review selected photos" }).getByRole("img"),
  ).toHaveCount(2);
  expect(await localSelection()).toBeUndefined();
  await saveSelection(panel);
  await expect(approve).toBeEnabled();
  expect(await localApproval()).toBeNull();
  await approve.click();
  await expect.poll(localApproval).toBe(version);
  await goIdle();
  await expect(privatePhoto).toBeVisible();
  expect(outgoingWrites).toEqual([]);
});
