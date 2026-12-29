import { expect, type APIRequestContext, type Page, type Request } from "@playwright/test";
import { Schema } from "effect";
import { GroupedSharedList } from "../../packages/domain/src/lists.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

const readGrouped = Schema.decodeUnknownSync(GroupedSharedList);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

const aisleNames = (page: Page) => page.getByRole("heading", { level: 3 });

async function seedList(request: APIRequestContext, origin: string, id: string, name: string) {
  const url = `${origin}/api/lists`;

  await expect(await request.post(url, { data: { id, name } })).toBeOK();

  return `${url}/${id}`;
}

async function openAisles(page: Page) {
  await page.getByRole("radio", { name: "By aisle" }).tap();
  await expect(group(page, "Unassigned")).toBeVisible();
}

async function chooseAisleAction(page: Page, name: string) {
  await button(page, "List actions").press("Enter");
  const action = page.getByRole("menuitem", { name, exact: true });
  await expect(action).toBeEnabled();
  await action.press("Enter");
}

async function addAisle(page: Page, name: string) {
  await chooseAisleAction(page, "Add aisle");

  const input = page.getByRole("textbox", { name: "Aisle name" });

  await expect(input).toBeFocused();
  await input.fill(name);
  await input.press("Enter");
  await expect(group(page, name)).toBeVisible();
  await expect(button(page, "List actions")).toBeFocused();
}

async function moveItem(page: Page, text: string, name: string) {
  await button(page, `Move ${text}`).tap();

  const select = page.getByRole("combobox", { name: "Destination aisle" });

  await expect(select).toBeFocused();
  await select.click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  await button(page, "Move item").press("Enter");

  const item = group(page, name).getByRole("checkbox", { name: text, exact: true });

  await expect(item).toBeFocused();
}

test("shops by aisle at 320px, keeps check order and follows another display", async ({
  page,
  browser,
  request,
  emptyHousehold,
}) => {
  const list = await seedList(request, emptyHousehold, "groceries", "Groceries");
  const url = `${emptyHousehold}/lists?list=groceries`;

  for (const [id, text] of [
    ["pears", "Pears"],
    ["bread", "Bread"],
    ["oats", "Oats"],
  ]) {
    await expect(await request.post(`${list}/items`, { data: { id, text } })).toBeOK();
  }

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(url);
  const flat = page.getByRole("list", { name: "Items", exact: true }).getByRole("checkbox");

  await expect(flat).toHaveText(["Pears", "Bread", "Oats"]);
  await expect(page.getByRole("radio", { name: "List", exact: true })).toBeChecked();
  await button(page, "List actions").tap();
  await expect(page.getByRole("menuitem")).toHaveText(["Templates"]);
  await page.keyboard.press("Escape");
  await expect(button(page, "List actions")).toBeFocused();
  await openAisles(page);
  await addAisle(page, "Produce");
  await addAisle(page, "Bakery");
  await moveItem(page, "Oats", "Produce");
  await moveItem(page, "Pears", "Produce");
  await moveItem(page, "Bread", "Bakery");

  const wall = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });

  try {
    const display = await wall.newPage();
    await display.goto(`${url}&density=wall`);
    await expect(display.getByRole("list", { name: "Items", exact: true })).toBeVisible();
    await openAisles(display);
    await expect(aisleNames(display)).toHaveText(["Produce", "Bakery", "Unassigned"]);

    const produce = group(page, "Produce").getByRole("checkbox");

    await expect(produce).toHaveText(["Pears", "Oats"]);
    await produce.first().press("Space");
    await expect(produce).toHaveText(["Oats", "Pears"]);
    await expect(produce.last()).toBeChecked();
    await expect(produce.last()).toBeEnabled();

    const wallPears = group(display, "Produce").getByRole("checkbox", { name: "Pears" });

    await expect(wallPears).toBeChecked();
    await wallPears.tap();
    await expect(produce).toHaveText(["Pears", "Oats"]);
    await expect(produce.first()).not.toBeChecked();

    await page.route(list, (route) => route.abort("connectionreset"));
    await produce.first().press("Space");
    await expect(produce.last()).toBeChecked();
    await expect(button(page, "Try again to load this list")).toBeVisible();
    await expect(produce.last()).toBeEnabled();
    await produce.last().press("Space");
    await expect(produce).toHaveText(["Pears", "Oats"]);
    await failReadsUntilNextClick(page, "/api/lists/groceries");
    await page.unroute(list);
    await button(page, "Try again to load this list").tap();
    await expect(button(page, "Try again to load this list")).toBeHidden();

    await moveItem(page, "Oats", "Unassigned");
    await page.getByRole("textbox", { name: "Add items" }).fill("3 limes\n3 limes");
    await button(page, "Add items").tap();
    await expect(group(display, "Unassigned").getByRole("checkbox")).toHaveText([
      "Oats",
      "3 limes",
      "3 limes",
    ]);

    await chooseAisleAction(page, "Manage aisles");
    const up = button(page, "Move up Bakery");

    await up.press("Enter");
    await expect(aisleNames(display)).toHaveText(["Bakery", "Produce", "Unassigned"]);
    await expect(up).toBeDisabled();
    await expect(up).not.toBeFocused();
    await expect(button(page, "Move down Bakery")).toBeEnabled();

    await wall.setOffline(true);
    await expect(display.getByRole("status").filter({ hasText: "Offline." })).toBeVisible();

    const longName = "Bakery".padEnd(120, "y");

    try {
      await button(page, "Rename Bakery").press("Enter");
      const name = page.getByRole("textbox", { name: "Aisle name" });

      await name.fill(longName);
      await name.press("Enter");
      await expect(group(page, longName)).toBeVisible();
      await expect(group(display, "Bakery")).toBeVisible();
    } finally {
      await wall.setOffline(false);
    }

    await expect(group(display, longName)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await button(page, `Delete ${longName}`).press("Enter");
    await expect(button(page, "Cancel")).toBeFocused();
    await expect(
      page.getByText(/Items in this aisle will stay on the list under Unassigned/u),
    ).toBeVisible();
    await button(page, "Confirm delete aisle").press("Enter");
    await expect(aisleNames(display)).toHaveText(["Produce", "Unassigned"]);
    await expect(group(display, "Unassigned").getByRole("checkbox")).toHaveText([
      "Bread",
      "Oats",
      "3 limes",
      "3 limes",
    ]);
    await expect(button(page, "List actions")).toBeFocused();

    await page.getByRole("radio", { name: "List", exact: true }).tap();
    await expect(flat).toHaveText(["Pears", "Bread", "Oats", "3 limes", "3 limes"]);
  } finally {
    await wall.close();
  }
});

test("recovers from stale catalog writes and a lost placement response", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const list = await seedList(request, emptyHousehold, "groceries", "Groceries");
  const aisles = `${list}/aisles`;
  const grouped = async () => readGrouped(await (await request.get(`${list}/grouped`)).json());

  for (const [id, name] of [
    ["produce", "Produce"],
    ["bakery", "Bakery"],
  ]) {
    await expect(await request.post(aisles, { data: { id, name } })).toBeOK();
  }

  await expect(
    await request.post(`${list}/items`, { data: { id: "pears", text: "Pears" } }),
  ).toBeOK();
  await page.goto(`${emptyHousehold}/lists?list=groceries`);
  await openAisles(page);

  await page.route(
    `${list}/items/pears/aisle`,
    async (route) => {
      const committed = await route.fetch();

      expect(committed.ok()).toBe(true);
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await moveItem(page, "Pears", "Produce");
  await expect(page.getByRole("status").filter({ hasText: "Item moved." })).toBeVisible();
  expect((await grouped()).aisles[0]?.items.map(({ id }) => id)).toEqual(["pears"]);

  await chooseAisleAction(page, "Manage aisles");
  await page.route(
    `${list}/aisle-order`,
    async (route) => {
      await expect(await request.post(aisles, { data: { id: "dairy", name: "Dairy" } })).toBeOK();
      await route.continue();
    },
    { times: 1 },
  );
  await button(page, "Move up Bakery").press("Enter");
  await expect(page.getByRole("alert")).toContainText("The aisle order changed.");
  await expect(aisleNames(page)).toHaveText(["Produce", "Bakery", "Dairy", "Unassigned"]);
  await button(page, "Move up Bakery").press("Enter");
  await expect(aisleNames(page)).toHaveText(["Bakery", "Produce", "Dairy", "Unassigned"]);

  const changeProduce = async (name: string) => {
    const aisle = (await grouped()).aisles.find(({ id }) => id === "produce");

    await expect(
      await request.put(`${aisles}/produce`, { data: { name, version: aisle?.version } }),
    ).toBeOK();
  };

  const input = page.getByRole("textbox", { name: "Aisle name" });

  await button(page, "Rename Produce").press("Enter");
  await input.fill("Fruit");
  await page.route(
    `${aisles}/produce`,
    async (route) => {
      await changeProduce("Greens");
      await route.continue();
    },
    { times: 1 },
  );
  await input.press("Enter");
  await expect(page.getByRole("alert")).toContainText("The aisle or item changed.");
  await expect(input).toHaveValue("Fruit");
  await expect(page.getByText("Currently named “Greens”.")).toBeVisible();
  await input.press("Enter");
  await expect(group(page, "Fruit")).toBeVisible();

  await button(page, "Delete Fruit").press("Enter");
  await page.route(
    `${aisles}/produce?*`,
    async (route) => {
      await changeProduce("Fresh fruit");
      await route.continue();
    },
    { times: 1 },
  );
  await button(page, "Confirm delete aisle").press("Enter");
  await expect(page.getByRole("alert")).toContainText("The aisle or item changed.");
  await expect(page.getByText(/Delete “Fresh fruit”/u)).toBeVisible();
  await button(page, "Confirm delete aisle").press("Enter");
  await expect(group(page, "Fresh fruit")).toBeHidden();
  await expect(group(page, "Unassigned").getByRole("checkbox", { name: "Pears" })).toBeVisible();
});

test("reuses an interrupted aisle creation and protects its draft on another wall list", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const list = await seedList(request, emptyHousehold, "groceries", "Groceries");
  await seedList(request, emptyHousehold, "errands", "Errands");
  await page.clock.install();
  await page.goto(`${emptyHousehold}/settings`);
  const idle = page.getByRole("switch", { name: "Return to Today when idle" });

  await idle.click();
  await expect(idle).toHaveAttribute("aria-checked", "true");
  await expect(idle).toBeEnabled();

  const search = "?density=wall";
  const groceries = `${emptyHousehold}/lists${search}&list=groceries`;

  const reads = new Set<Request>();

  page.on("request", (request) => {
    if (request.method() === "GET" && /\/api\/(?:lists|displays)(?:[/?]|$)/u.test(request.url())) {
      reads.add(request);
    }
  });
  page.on("requestfinished", (request) => reads.delete(request));
  page.on("requestfailed", (request) => reads.delete(request));

  const advanceIdle = async () => {
    await expect.poll(() => reads.size).toBe(0);
    await page.clock.fastForward(121_000);
  };

  await page.goto(groceries);
  await openAisles(page);
  await expect(page.locator(".app :active")).toHaveCount(0);
  await chooseAisleAction(page, "Add aisle");
  const input = page.getByRole("textbox", { name: "Aisle name" });
  await input.fill("Freezer");

  const bodies: Array<string | null> = [];

  await page.route(`${list}/aisles`, async (route) => {
    bodies.push(route.request().postData());

    if (bodies.length === 1) {
      await route.abort("connectionreset");
    } else {
      await route.continue();
    }
  });
  await input.press("Enter");
  await expect(button(page, "Retry adding aisle")).toBeEnabled();
  await expect(input).toHaveAttribute("readonly", "");

  const chooser = page.getByRole("tablist", { name: "Household lists" });
  await chooser.getByRole("tab", { name: "Errands" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
  await advanceIdle();
  await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
  await expect(input).toBeHidden();
  await chooser.getByRole("tab", { name: "Groceries" }).press("Enter");
  await expect(input).toHaveValue("Freezer");
  await expect(button(page, "Retry adding aisle")).toBeEnabled();
  await button(page, "Retry adding aisle").press("Enter");
  await expect(group(page, "Freezer")).toBeVisible();
  expect(bodies).toEqual([bodies[0], bodies[0]]);
  await expect(page.getByText("This list is empty. Your aisles are still saved.")).toBeVisible();

  await page.clock.runFor(500);
  await advanceIdle();
  await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
});
