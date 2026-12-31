import { expect, test, type Page } from "../support/browser-test.ts";
import { contrast } from "../support/contrast.ts";

function appearance(page: Page) {
  const panel = page.getByRole("region", { name: "Appearance" });

  return {
    panel,
    choice: (name: string) => panel.getByRole("radio", { name, exact: true }),
    save: panel.getByRole("button", { name: "Save appearance" }),
    alert: panel.getByRole("alert").filter({ hasText: /./u }),
    id: page.getByRole("region", { name: "Display", exact: true }).getByText(/^[0-9a-f-]{36}$/u),
    root: page.locator("html"),
  };
}

test("applies confirmed appearance to this installation, routes, dialogs and the offline canvas", async ({
  page,
  context,
  browser,
  request,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/settings");
  const settings = appearance(page);
  await expect(settings.choice("System")).toBeEnabled();
  await expect(settings.choice("System")).toBeChecked();
  await expect(settings.choice("Orchard")).toBeChecked();

  const sibling = await context.newPage();
  const separate = await browser.newContext();

  try {
    await sibling.goto("/today?density=wall");
    await expect(sibling.getByRole("heading", { name: "Today", exact: true })).toBeVisible();

    const id = await settings.id.innerText();
    const endpoint = `/api/displays/${id}`;
    const launch = await (await request.get(endpoint)).json();
    const schedule = await (await request.get(`${endpoint}/night-schedule`)).json();

    await settings.choice("System").press("ArrowRight");
    await expect(settings.choice("Light")).toBeFocused();
    await expect(settings.choice("Light")).toBeChecked();
    await settings.choice("Dark").tap();
    await settings.choice("Plum").tap();
    await expect(settings.root).not.toHaveAttribute("data-theme");
    await settings.save.tap();
    await expect(settings.root).toHaveAttribute("data-theme", "dark");
    await expect(settings.root).toHaveAttribute("data-palette", "plum");
    await expect(sibling.locator("html")).toHaveAttribute("data-palette", "plum");
    await expect
      .poll(async () => (await request.get(`${endpoint}/appearance`)).json())
      .toEqual({ id, version: 1, colorScheme: "dark", palette: "plum" });
    expect(await (await request.get(endpoint)).json()).toEqual(launch);
    expect(await (await request.get(`${endpoint}/night-schedule`)).json()).toEqual(schedule);

    await page.getByRole("link", { name: "Meals", exact: true }).click();
    const dinnerPlan = page.getByRole("region", { name: "Dinner plan" });
    await expect(dinnerPlan.getByRole("listitem")).toHaveCount(7);
    await page.getByRole("button", { name: "New meal" }).click();
    const dialog = page.getByRole("dialog", { name: "New meal" });
    const input = dialog.getByRole("textbox", { name: "Meal name" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS("background-color", "rgb(51, 42, 61)");
    await expect(input).toHaveCSS("color-scheme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(40, 33, 48)");

    const other = await separate.newPage();
    await other.goto("/settings");
    await expect(appearance(other).id).not.toHaveText(id);
    await expect(appearance(other).choice("Orchard")).toBeChecked();
    await expect(appearance(other).root).not.toHaveAttribute("data-palette");

    await page.route("**/api/changes", (route) => route.abort());
    const appearanceUrl = `${endpoint}/appearance`;
    let awaitingRetry = false;

    await page.route(appearanceUrl, async (route) => {
      const clicked =
        awaitingRetry &&
        (await page.evaluate(() => document.documentElement.dataset["appearanceRetried"]));

      return clicked === "true" ? route.continue() : route.abort();
    });
    await page.goto("/settings");
    await expect(settings.root).toHaveAttribute("data-theme", "dark");
    await expect(settings.root).toHaveAttribute("data-palette", "plum");
    await expect(settings.choice("Plum")).toBeChecked();
    await expect(settings.alert).toHaveText("Couldn’t load the saved appearance.");
    await expect(settings.choice("Plum")).toBeDisabled();
    const retry = settings.panel.getByRole("button", { name: "Try again to load appearance" });
    await expect(retry).toBeEnabled();
    await retry.evaluate((button) => {
      button.addEventListener(
        "click",
        () => {
          document.documentElement.dataset["appearanceRetried"] = "true";
        },
        { once: true },
      );
    });
    awaitingRetry = true;

    const recovered = page.waitForResponse(
      (response) => response.request().method() === "GET" && response.url().endsWith(appearanceUrl),
    );

    await retry.click();
    expect((await recovered).status()).toBe(200);
    await expect(settings.choice("Dark")).toBeEnabled();
    await expect(settings.choice("Plum")).toBeEnabled();
    await page.unroute(appearanceUrl);
    await page.unroute("**/api/changes");
    await settings.choice("System").click();
    await settings.save.click();
    await expect(settings.root).not.toHaveAttribute("data-theme");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 238, 245)");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(40, 33, 48)");

    await settings.choice("Orchard").press("ArrowRight");
    await expect(settings.choice("Cider")).toBeFocused();
    await expect(settings.choice("Cider")).toBeChecked();
    await settings.choice("Slate").click();
    const separateId = await appearance(other).id.innerText();
    await sibling.evaluate(
      (next) => localStorage.setItem("fridgedoor.display-id", next),
      separateId,
    );
    await expect(settings.choice("Orchard")).toBeChecked();
    await expect(settings.choice("System")).toBeEnabled();
    await expect(settings.root).not.toHaveAttribute("data-palette");
    await expect(settings.save).toBeDisabled();
  } finally {
    await separate.close();
    await sibling.close();
  }
});

test("preserves a pending draft through a stale write and a failed retry", async ({
  page,
  request,
}) => {
  await page.goto("/settings");
  const settings = appearance(page);
  const id = await settings.id.innerText();
  const endpoint = `/api/displays/${id}/appearance`;
  const match = "**/api/displays/*/appearance";

  await settings.choice("Plum").click();
  await page.route(match, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();

    const external = await request.put(endpoint, {
      data: { version: 0, colorScheme: "light", palette: "cider" },
    });

    await expect(external).toBeOK();

    const stale = await route.fetch();
    expect(stale.status()).toBe(409);
    await route.fulfill({ response: stale });
  });

  await settings.save.focus();
  await expect(settings.save).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(settings.alert).toContainText("Saved choices are Light and Cider.");
  await expect(settings.save).toHaveJSProperty("disabled", true);
  await expect(settings.save).not.toBeFocused();
  await expect(settings.root).toHaveAttribute("data-palette", "cider");
  await expect(settings.choice("Plum")).toBeChecked();
  await expect(settings.save).toBeDisabled();
  await page.unroute(match);

  await settings.panel.getByRole("button", { name: "Keep my choices" }).click();
  await expect(settings.save).toBeFocused();
  await page.route(match, (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await settings.save.click();
  await expect(settings.alert).toContainText("Couldn’t confirm the save");
  await expect(settings.choice("Plum")).toBeChecked();
  await expect(settings.root).toHaveAttribute("data-palette", "cider");
  await page.unroute(match);

  await settings.save.click();
  await expect(settings.root).toHaveAttribute("data-palette", "plum");
  await expect
    .poll(async () => (await request.get(endpoint)).json())
    .toMatchObject({ version: 2, colorScheme: "system", palette: "plum" });
});

test("keeps each palette preview legible in both schemes and fits narrow Settings", async ({
  page,
}, testInfo) => {
  if (testInfo.project.use.viewport?.width === 390) {
    await page.setViewportSize({ width: 320, height: 800 });
  }

  await page.goto("/settings");
  const settings = appearance(page);
  const palettes = settings.panel.getByRole("radiogroup", { name: "Palette" });
  await expect(palettes.getByRole("radio")).toHaveCount(4);
  const previews = palettes.locator("[data-palette]");
  const marker = ".appearance-preview-accent svg";
  await expect(previews.locator(marker)).toHaveCount(1);
  await expect(palettes.locator(`[data-palette="orchard"] ${marker}`)).toBeVisible();
  await settings.choice("Orchard").press("ArrowRight");
  await expect(settings.choice("Cider")).toBeFocused();
  await expect(settings.choice("Cider")).toBeChecked();
  await settings.choice("Slate").click();
  await expect(settings.choice("Slate")).toBeChecked();
  await expect(previews.locator(marker)).toHaveCount(1);
  await expect(palettes.locator(`[data-palette="slate"] ${marker}`)).toBeVisible();

  for (const scheme of ["Light", "Dark"]) {
    await settings.choice(scheme).click();

    const canvases = new Set<string>();

    for (const preview of await previews.all()) {
      canvases.add(await preview.evaluate((element) => getComputedStyle(element).backgroundColor));
      const text = await contrast(preview.locator(".appearance-preview-heading"), "[data-palette]");
      const accent = await contrast(preview.locator(".appearance-preview-accent"));

      expect(text.ratio).toBeGreaterThanOrEqual(4.5);
      expect(accent.ratio).toBeGreaterThanOrEqual(4.5);
      expect(text.lightInk).toBe(scheme === "Dark");
    }

    expect(canvases.size).toBe(4);
  }

  await expect(previews).toHaveCount(4);

  const fits = await settings.panel.evaluate((panel) => {
    const { left, right } = panel.getBoundingClientRect();
    const cards = panel.querySelectorAll("label:has(input[type=radio])");
    const schemes = panel.querySelectorAll("[role=radio]");

    return (
      cards.length === 4 &&
      schemes.length === 3 &&
      [...cards, ...schemes].every((choice) => {
        const rect = choice.getBoundingClientRect();

        return rect.left >= left && rect.right <= right && rect.width > 0;
      })
    );
  });

  expect(fits).toBe(true);
});

test("keeps Save focused and usable during a background appearance refresh", async ({
  page,
  request,
}) => {
  const connected = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/changes" && r.ok(),
  );

  await page.goto("/settings");
  await connected;
  const settings = appearance(page);
  await settings.choice("Plum").click();
  await settings.save.focus();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const resumed = Promise.withResolvers<void>();
  const match = "**/api/displays/*/appearance";

  await page.route(match, async (route) => {
    if (route.request().method() === "GET") {
      started.resolve();
      await release.promise;
      await route.continue();
      resumed.resolve();

      return;
    }

    release.resolve();
    await resumed.promise;
    await route.continue();
  });

  try {
    const response = await request.put(`/api/displays/${crypto.randomUUID()}/appearance`, {
      data: { version: 0, colorScheme: "light", palette: "cider" },
    });

    await expect(response).toBeOK();
    await started.promise;
    await expect(settings.save).toBeFocused();
    await expect(settings.save).toBeEnabled();
    await page.keyboard.press("Enter");
    await expect(settings.root).toHaveAttribute("data-palette", "plum");
    await expect(settings.save).toHaveJSProperty("disabled", true);
    await expect(settings.save).not.toBeFocused();
    await expect(settings.choice("Plum")).toBeEnabled();
    await settings.choice("Plum").press("ArrowRight");
    await expect(settings.choice("Slate")).toBeFocused();
    await settings.choice("Slate").press("Enter");
    await expect(settings.root).toHaveAttribute("data-palette", "slate");
    await expect(settings.save).toHaveJSProperty("disabled", true);
    await expect(settings.save).not.toBeFocused();
  } finally {
    release.resolve();
    await page.unroute(match);
  }
});

test("takes keys on the choices once the saved appearance shows, before the save answers", async ({
  page,
  request,
}) => {
  const connected = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/changes" && r.ok(),
  );

  await page.goto("/settings");
  await connected;
  const settings = appearance(page);
  const endpoint = `/api/displays/${await settings.id.innerText()}/appearance`;
  const match = "**/api/displays/*/appearance";
  const release = Promise.withResolvers<void>();
  let held = false;

  await page.route(match, async (route) => {
    if (route.request().method() !== "PUT" || held) return route.continue();

    held = true;

    const response = await route.fetch();
    await release.promise;
    await route.fulfill({ response });
  });

  try {
    await settings.choice("Plum").click();
    await settings.save.focus();
    await expect(settings.save).toBeEnabled();
    await page.keyboard.press("Enter");
    await expect(settings.root).toHaveAttribute("data-palette", "plum");
    await expect(settings.choice("Plum")).toBeEnabled();
    await settings.choice("Plum").press("ArrowRight");
    await expect(settings.choice("Slate")).toBeFocused();
    await expect(settings.choice("Slate")).toBeChecked();

    const answered = page.waitForResponse((r) => r.request().method() === "PUT" && r.ok());
    release.resolve();
    await answered;
    await expect(settings.choice("Slate")).toBeFocused();
    await expect(settings.choice("Slate")).toBeChecked();
    await settings.choice("Slate").press("Enter");
    await expect(settings.root).toHaveAttribute("data-palette", "slate");
    await expect(settings.save).toHaveJSProperty("disabled", true);
    await expect(settings.save).not.toBeFocused();
    await expect
      .poll(async () => (await request.get(endpoint)).json())
      .toMatchObject({ version: 2, palette: "slate" });
  } finally {
    release.resolve();
    await page.unroute(match);
  }
});
