import { expect, type APIRequestContext, type Page, type Request } from "@playwright/test";
import { Schema } from "effect";
import { ListItem, ListTemplate, SharedListDetail } from "../../packages/domain/src/lists.ts";
import { asked } from "../support/discard-question.ts";
import { test } from "../support/isolated-household.ts";
import { pressOption } from "../support/pick-controls.ts";

const source = { id: "groceries", name: "Groceries" };

const readItem = Schema.decodeUnknownSync(ListItem);

const readTemplate = Schema.decodeUnknownSync(ListTemplate);

const readList = Schema.decodeUnknownSync(SharedListDetail);

const readTemplates = Schema.decodeUnknownSync(Schema.Array(ListTemplate));

async function openTemplates(page: Page) {
  await launch(page).press("Enter");
  await page.getByRole("menuitem", { name: "Templates", exact: true }).press("Enter");
}

function launch(page: Page) {
  return page.getByRole("button", { name: "List actions", exact: true });
}

function chooser(page: Page) {
  return page.getByRole("dialog", { name: "List templates", exact: true });
}

function saveDialog(page: Page) {
  return page.getByRole("dialog", { name: "Save as template", exact: true });
}

async function choose(page: Page, name: string, nth = 0) {
  await chooser(page).getByRole("combobox", { name: "Template" }).click();
  await pressOption(page.getByRole("option", { name, exact: true }).nth(nth));
  await expect(page.getByRole("listbox")).toBeHidden();
}

async function templateId(request: APIRequestContext, origin: string, name: string) {
  const templates = readTemplates(await (await request.get(`${origin}/api/list-templates`)).json());

  return templates.find((template) => template.name === name)?.id;
}

async function openSave(page: Page) {
  await openTemplates(page);
  await chooser(page).getByRole("button", { name: "Save as template" }).press("Enter");

  return saveDialog(page).getByRole("textbox", { name: "Template name" });
}

async function seedList(request: APIRequestContext, origin: string) {
  const listUrl = `${origin}/api/lists/${source.id}`;
  await expect(await request.post(`${origin}/api/lists`, { data: source })).toBeOK();

  return listUrl;
}

test("saves, copies and deletes a named template by keyboard at 320px", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seedList(request, emptyHousehold);
  const templatesUrl = `${emptyHousehold}/api/list-templates`;
  const added = await request.post(`${listUrl}/items`, { data: { id: "first", text: "Pears" } });

  await expect(added).toBeOK();
  const { id, text, version } = readItem(await added.json());

  await expect(
    await request.put(`${listUrl}/items/${id}`, { data: { text, version, checked: true } }),
  ).toBeOK();
  await expect(
    await request.post(`${listUrl}/items`, { data: { id: "second", text: "Pears" } }),
  ).toBeOK();
  const before = readList(await (await request.get(listUrl)).json());

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${emptyHousehold}/lists?view=by-person&list=${source.id}`);
  await page.getByRole("textbox", { name: "Add items" }).fill("Draft oats");
  await page.getByRole("button", { name: "New list", exact: true }).press("Enter");
  const ordinaryListName = page.getByRole("textbox", { name: "List name", exact: true });
  await ordinaryListName.fill("Draft list");

  const templateName = await openSave(page);
  await expect(templateName).toBeFocused();
  await templateName.fill("Weekly shopping");
  await templateName.press("Enter");
  const dialog = chooser(page);
  await expect(dialog.getByRole("status")).toHaveText(["Saved “Weekly shopping”."]);
  const title = dialog.getByRole("heading", { name: "List templates" });
  await expect(title).toBeFocused();
  const templates = dialog.getByRole("combobox", { name: "Template" });

  await expect(templates).toHaveText("Weekly shopping");
  await expect.poll(async () => (await templates.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await templates.press("Enter");
  await expect(page.getByRole("option", { name: "Weekly shopping" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(dialog).toBeVisible();
  const selected = await templateId(request, emptyHousehold, "Weekly shopping");
  await expect(dialog.getByRole("listitem")).toHaveText(["Pears", "Pears"]);
  await expect(
    await dialog.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

  await dialog.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(launch(page)).toBeFocused();
  await openTemplates(page);
  await choose(page, "Weekly shopping");
  const name = dialog.getByRole("textbox", { name: "New list name" });

  await name.fill("Saturday groceries");
  await name.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Saturday groceries" })).toBeVisible();
  await expect(ordinaryListName).toHaveValue("Draft list");
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "by-person");
  const copyId = new URL(page.url()).searchParams.get("list");
  const copyUrl = `${emptyHousehold}/api/lists/${copyId}`;
  const copy = readList(await (await request.get(copyUrl)).json());

  expect(copy.id).not.toBe(source.id);
  expect(copy.items.map(({ text, checked }) => ({ text, checked }))).toEqual([
    { text: "Pears", checked: false },
    { text: "Pears", checked: false },
  ]);
  expect(copy.items.map(({ id }) => id)).not.toEqual(before.items.map(({ id }) => id));

  await openTemplates(page);
  await choose(page, "Weekly shopping");
  await dialog.getByRole("button", { name: "Delete template" }).press("Enter");
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  await expect(confirm.getByRole("listitem")).toHaveText(["Pears", "Pears"]);
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(confirm.getByRole("button", { name: "Cancel" })).toHaveAccessibleDescription(
    /original list and all lists created.*kept/,
  );
  await expect(await request.get(`${templatesUrl}/${selected}`)).toBeOK();
  await confirm.getByRole("button", { name: "Confirm delete" }).press("Enter");
  await expect(dialog.getByRole("status")).toHaveText(["Template removed."]);
  await expect(title).toBeFocused();
  expect((await request.get(`${templatesUrl}/${selected}`)).status()).toBe(404);
  expect(readList(await (await request.get(listUrl)).json())).toEqual(before);
  expect(readList(await (await request.get(copyUrl)).json())).toEqual(copy);

  await page.keyboard.press("Escape");
  await expect(launch(page)).toBeFocused();
  await page.getByRole("tab", { name: "Groceries", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Groceries", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add items" })).toHaveValue("Draft oats");
});

test("retries identical saves and copies after the source and template disappear", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seedList(request, emptyHousehold);
  const templatesUrl = `${emptyHousehold}/api/list-templates`;
  const search = "?view=by-person&density=wall";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${emptyHousehold}/lists${search}&list=${source.id}`);
  await expect(launch(page)).toHaveCSS("height", "56px");
  const name = await openSave(page);
  await name.fill("Camping");

  const before = readList(await (await request.get(listUrl)).json());
  await expect(
    await request.put(listUrl, { data: { version: before.version, name: "Pantry" } }),
  ).toBeOK();
  await expect(page.getByRole("heading", { name: "Pantry", includeHidden: true })).toBeAttached();
  await expect(name).toHaveValue("Camping");
  const saves: Array<string | null> = [];

  await page.route(templatesUrl, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();

      return;
    }

    saves.push(route.request().postData());

    if (saves.length > 1) {
      await route.continue();

      return;
    }

    await expect(await route.fetch()).toBeOK();
    await route.abort("connectionreset");
  });

  await name.press("Enter");
  const saving = saveDialog(page);
  await expect(saving.getByRole("alert")).toHaveText(/template may already have been saved/);
  await page.keyboard.press("Escape");
  const { question, keep } = asked(page, "close");
  await expect(question).toContainText("You won’t be able to retry after closing.");
  await keep.tap();
  await expect(question).toHaveCount(0);
  const renamed = readList(await (await request.get(listUrl)).json());
  await expect(await request.delete(listUrl, { params: { version: renamed.version } })).toBeOK();
  await saving.getByRole("button", { name: "Retry", exact: true }).tap();
  await expect(chooser(page).getByRole("status")).toHaveText(["Saved “Camping”."]);
  expect(saves).toHaveLength(2);
  expect(saves[1]).toBe(saves[0]);

  await choose(page, "Camping");
  const templateUrl = `${templatesUrl}/${await templateId(request, emptyHousehold, "Camping")}`;
  const template = readTemplate(await (await request.get(templateUrl)).json());
  const copies: Array<string | null> = [];
  const committed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  await page.route(`${templateUrl}/instantiate`, async (route) => {
    copies.push(route.request().postData());

    if (copies.length > 1) {
      await route.continue();

      return;
    }

    await expect(await route.fetch()).toBeOK();
    committed.resolve();
    await release.promise;
    await route.abort("connectionreset");
  });

  await chooser(page).getByRole("textbox", { name: "New list name" }).fill("Festival packing");
  await chooser(page).getByRole("button", { name: "Create list from template" }).tap();

  try {
    await expect(chooser(page).getByRole("status")).toHaveText("Creating list…");
    await page.keyboard.press("Escape");
    await expect(chooser(page)).toBeVisible();
    await committed.promise;
    await expect(
      await request.delete(templateUrl, { params: { version: template.version } }),
    ).toBeOK();
  } finally {
    release.resolve();
  }

  await expect(chooser(page).getByRole("alert")).toHaveText(/list may already have been created/);
  await chooser(page).getByRole("button", { name: "Retry", exact: true }).tap();
  await expect(chooser(page)).toBeHidden();
  await expect(page.getByRole("heading", { name: "Festival packing" })).toBeVisible();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "by-person" && url.searchParams.get("density") === "wall",
  );
  expect(copies).toHaveLength(2);
  expect(copies[1]).toBe(copies[0]);
});

test("requires fresh delete confirmation after a conflict and releases wall idle on deliberate exit", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seedList(request, emptyHousehold);
  const templatesUrl = `${emptyHousehold}/api/list-templates`;

  const created = await request.post(templatesUrl, {
    data: { id: "camping", sourceListId: source.id, name: "Camping" },
  });

  await expect(created).toBeOK();
  const template = readTemplate(await created.json());
  const templateUrl = `${templatesUrl}/${template.id}`;
  const householdList = readList(await (await request.get(listUrl)).json());
  const search = "?view=by-person&density=wall";
  await page.clock.install();
  await page.addInitScript(() => {
    /** Playwright stamps a press on first read. Kit compares it with the time the popup opened. */
    const stampPress = (event: MouseEvent) => void event.timeStamp;
    window.addEventListener("mousedown", stampPress, { capture: true });
  });
  await page.goto(`${emptyHousehold}/settings${search}`);
  const idle = page.getByRole("switch", { name: "Return to Today when idle" });
  await expect(idle).toBeEnabled();

  const displayId = await page
    .getByRole("region", { name: "Display" })
    .getByText(/^[0-9a-f-]{36}$/u)
    .innerText();

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url() === `${emptyHousehold}/api/displays/${displayId}`,
  );

  await idle.press("Space");
  await expect(idle).toHaveAttribute("aria-checked", "true");
  await expect(idle).toBeEnabled();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ id: displayId, wallIdleReturn: true });

  const pending = new Set<Request>();
  page.on("request", (req) => {
    if (/\/api\/(?:lists|list-templates|displays)(?:[/?]|$)/u.test(req.url())) pending.add(req);
  });
  page.on("requestfinished", (req) => pending.delete(req));
  page.on("requestfailed", (req) => pending.delete(req));

  const advanceIdle = async () => {
    await expect.poll(() => pending.size).toBe(0);
    await page.clock.fastForward(121_000);
  };

  const lists = `${emptyHousehold}/lists${search}&list=${source.id}`;
  const stale = { ...template, name: "Camping (earlier)", version: "earlier-version" };
  const expectedVersions = [stale.version, template.version];
  const catalogReads = new WeakMap<Request, number>();
  let completedDeletes = 0;

  await page.route(templatesUrl, async (route) => {
    const req = route.request();
    expect(req.method()).toBe("GET");
    catalogReads.set(req, completedDeletes);

    if (completedDeletes === 0) {
      await route.fulfill({ json: [stale] });
    } else {
      await route.continue();
    }
  });

  const versions: Array<string | null> = [];
  await page.route(
    (url) => `${url.origin}${url.pathname}` === templateUrl,
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());

      if (req.method() === "GET" && url.search === "") {
        await route.continue();

        return;
      }

      expect(req.method()).toBe("DELETE");
      const version = url.searchParams.get("version");
      expect(version).toBe(expectedVersions[versions.length]);
      const attempt = versions.push(version);
      const response = await route.fetch();

      if (attempt === 1) {
        expect(response.status()).toBe(409);
        completedDeletes = attempt;
        await route.fulfill({ response });
      } else {
        expect(response.status()).toBe(204);
        completedDeletes = attempt;
        await route.abort("connectionreset");
      }
    },
  );

  const waitForCatalog = (afterDelete: number) =>
    page.waitForResponse((response) => catalogReads.get(response.request()) === afterDelete);

  await page.goto(lists);
  await openTemplates(page);
  const dialog = chooser(page);
  await choose(page, stale.name);
  await dialog.getByRole("button", { name: "Delete template" }).press("Enter");
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  const remove = confirm.getByRole("button", { name: "Confirm delete" });
  await expect(confirm).toContainText(`Delete “${stale.name}”?`);
  await expect(remove).toBeEnabled();
  await advanceIdle();
  await expect(page).toHaveURL(lists);
  await expect(remove).toBeEnabled();
  const reloaded = waitForCatalog(1);
  await remove.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(/template changed/);
  await expect(dialog.getByRole("heading", { name: "List templates" })).toBeFocused();
  expect(await (await reloaded).json()).toEqual([template]);
  await expect(await request.get(templateUrl)).toBeOK();
  await expect(confirm).toBeHidden();
  await expect(dialog.getByRole("combobox", { name: "Template" })).toHaveText(template.name);
  await dialog.getByRole("button", { name: "Delete template" }).press("Enter");
  await expect(remove).toBeEnabled();
  await expect(confirm).toContainText(`Delete “${template.name}”?`);
  expect(versions).toEqual([stale.version]);
  const refreshed = waitForCatalog(2);
  await remove.press("Enter");

  const close = confirm.getByRole("button", { name: "Close without confirming" });
  await expect(close).toHaveAccessibleDescription(/template may already have been deleted/);
  expect(await (await refreshed).json()).toEqual([]);
  await advanceIdle();
  await expect(page).toHaveURL(lists);
  await close.press("Enter");
  await expect(launch(page)).toBeFocused();
  await page.clock.runFor(500);
  await advanceIdle();
  await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  expect(versions).toEqual(expectedVersions);
  expect(readList(await (await request.get(listUrl)).json())).toEqual(householdList);
});

test("shows the selected snapshot when template names match", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seedList(request, emptyHousehold);
  const templatesUrl = `${emptyHousehold}/api/list-templates`;

  for (const id of ["Coats", "Boots"]) {
    await expect(await request.post(`${listUrl}/items`, { data: { id, text: id } })).toBeOK();
    await expect(
      await request.post(templatesUrl, {
        data: { id, sourceListId: source.id, name: "Weekend" },
      }),
    ).toBeOK();
  }

  await page.goto(`${emptyHousehold}/lists`);
  await openTemplates(page);

  const dialog = chooser(page);

  await choose(page, "Weekend", 0);
  await expect(dialog.getByRole("listitem")).toHaveText(["Coats", "Boots"]);
  await choose(page, "Weekend", 1);
  await dialog.getByRole("button", { name: "Delete template" }).press("Enter");

  const confirm = page.getByRole("dialog", { name: "Delete template?" });

  await expect(confirm.getByRole("listitem")).toHaveText(["Coats"]);
  await confirm.getByRole("button", { name: "Confirm delete" }).press("Enter");
  await expect(dialog.getByRole("status")).toHaveText(["Template removed."]);
  await expect(await request.get(`${templatesUrl}/Boots`)).toBeOK();
  expect((await request.get(`${templatesUrl}/Coats`)).status()).toBe(404);
});
