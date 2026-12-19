import { expect, test, type Page } from "@playwright/test";

function settings(page: Page) {
  const panel = page.getByRole("region", { name: "Photo screensaver" });

  return {
    panel,
    toggle: panel.getByRole("switch", { name: "Enable demo slideshow" }),
    idle: panel.getByRole("spinbutton", { name: "Start after (seconds)" }),
    slide: panel.getByRole("spinbutton", { name: "Change every (seconds)" }),
    save: panel.getByRole("button", { name: "Save screensaver" }),
  };
}

async function displayUrl(page: Page) {
  const display = page.getByRole("region", { name: "Display", exact: true });
  const id = await display.getByText(/^[0-9a-f-]{36}$/u).innerText();

  return `/api/displays/${id}`;
}

test("reviews live per-display settings before saving a pending change", async ({
  page,
  request,
}) => {
  await page.goto("/settings");
  const form = settings(page);
  await expect(form.toggle).toBeEnabled();
  await expect(form.toggle).not.toBeChecked();
  await expect(form.idle).toHaveValue("300");
  await expect(form.slide).toHaveValue("30");

  await form.toggle.tap();
  await form.idle.fill("119");
  await expect(form.idle).toHaveAttribute("aria-invalid", "true");
  await expect(form.save).toBeDisabled();
  await form.idle.fill("120");
  await form.slide.fill("10");

  const endpoint = `${await displayUrl(page)}/screensaver`;
  await expect(
    await request.put(endpoint, {
      data: { version: 0, enabled: false, idleSeconds: 600, slideSeconds: 60 },
    }),
  ).toBeOK();

  await expect(form.panel.getByRole("alert")).toContainText("starts after 600 seconds");
  await expect(form.idle).toHaveValue("120");
  await expect(form.save).toBeDisabled();
  await form.panel.getByRole("button", { name: "Keep my changes" }).tap();
  await expect(form.save).toBeFocused();
  await form.slide.press("Enter");
  await expect(form.save).toBeFocused();
  await expect(form.save).toBeDisabled();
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
  await form.panel.getByRole("button", { name: "Discard changes" }).tap();
  await expect(form.save).toBeFocused();
  await expect(form.slide).toHaveValue("10");
});

test("rotates local wall images and uses the first touch or key only to wake", async ({
  page,
  request,
  browserName,
}) => {
  const now = Date.parse("2026-12-12T18:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await page.goto("/settings");
  const display = await displayUrl(page);
  await expect(
    await request.put(`${display}/screensaver`, {
      data: { version: 0, enabled: true, idleSeconds: 120, slideSeconds: 10 },
    }),
  ).toBeOK();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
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

          return timer;
        };
      },
      { once: true },
    );
  });

  const wall = "/tasks?density=wall";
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
    await expect(page).toHaveURL("/calendar?density=wall");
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
      await expect(page).toHaveURL("/calendar?density=wall");
      await expect(calendarLink).toHaveAttribute("data-activations", "1");
    } finally {
      await input.detach();
    }
  }
});
