import { Predicate } from "effect";
import { expect, test as base, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";

const test = base.extend<{ emptyHousehold: string }>({
  emptyHousehold: async ({ page }, use) => {
    const listener = createServer().listen(0, "127.0.0.1");
    await once(listener, "listening");
    const address = listener.address();

    if (address === null || Predicate.isString(address)) throw new Error("Expected a TCP address");
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    const origin = `http://127.0.0.1:${address.port}`;

    const server = spawn(process.execPath, ["apps/server/src/node/main.ts"], {
      env: {
        ...process.env,
        PORT: String(address.port),
        DATABASE_URL: ":memory:",
        FRIDGEDOOR_DEMO_DATA: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const closed = once(server, "close");
    let logs = "";
    server.stdout.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });
    server.stderr.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });

    try {
      await expect
        .poll(async () => (await fetch(`${origin}/api/health`).catch(() => undefined))?.ok, {
          timeout: 10_000,
        })
        .toBe(true);
      await use(origin);
    } catch (cause) {
      throw new Error(`Household test server logs:\n${logs}`, { cause });
    } finally {
      await page.close();
      server.kill("SIGTERM");
      await closed;
    }
  },
});

async function addMember(page: Page, name: string, colour: string) {
  await page.getByRole("button", { name: "Add member" }).tap();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("button", { name: colour, exact: true }).tap();
  await page.getByRole("button", { name: "Save member" }).tap();
  await expect(page.getByRole("button", { name: `Edit ${name}` })).toBeEnabled();
}

async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test("sets up a household, assigns the first task, completes it and undoes it", async ({
  page,
  emptyHousehold,
}, testInfo) => {
  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";
  await page.goto(`${emptyHousehold}/?view=by-person${density}`);
  await expect(page.getByRole("heading", { name: "Set up your household" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Task views" })).toHaveCount(0);
  await expectNoPageOverflow(page);

  await page.getByRole("link", { name: "Add household members" }).tap();
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page");
  await addMember(page, "Robin", "Forest");
  await addMember(page, "Kit", "Clay");
  await expectNoPageOverflow(page);

  await page.getByRole("navigation").getByRole("link", { name: "Tasks" }).tap();
  await expect(page).toHaveURL(`${emptyHousehold}/tasks?view=by-person${density}`);
  await expect(page.getByRole("heading", { name: "Add your first task" })).toBeVisible();
  await page.getByRole("button", { name: "Add first task" }).tap();
  const drawer = page.getByRole("dialog", { name: "Add task" });
  await drawer.getByRole("textbox", { name: "Title" }).fill("Feed the cat");
  await drawer.getByRole("button", { name: "Robin", exact: true }).tap();
  await expectNoPageOverflow(page);
  await drawer.getByRole("button", { name: "Save task" }).tap();
  await expect(drawer).toHaveCount(0);

  const done = page.getByRole("button", { name: "Mark Feed the cat done for Robin" });
  const undo = page.getByRole("button", { name: "Undo Feed the cat for Robin" });
  await done.tap();
  await expect(undo).toBeEnabled();
  await undo.tap();
  await expect(done).toBeEnabled();
  await expectNoPageOverflow(page);
});

test("renames, recolours and removes a household member", async ({ page, emptyHousehold }) => {
  await page.goto(`${emptyHousehold}/settings`);
  await addMember(page, "Kit", "Clay");
  await page.getByRole("button", { name: "Edit Kit" }).tap();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Katherine");
  await page.getByRole("button", { name: "Mint", exact: true }).tap();
  await page.getByRole("button", { name: "Save member" }).tap();
  await page.getByRole("button", { name: "Edit Katherine" }).tap();
  await expect(page.getByRole("textbox", { name: "Colour" })).toHaveValue("#8acfb2");
  await expect(page.getByRole("button", { name: "Mint", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Remove member" }).tap();
  const confirmation = page.getByRole("alertdialog", { name: "Remove Katherine?" });
  await expect(confirmation.getByText(/no remaining assignees move to Up for Grabs/)).toBeVisible();
  await confirmation.getByRole("button", { name: "Confirm removal" }).tap();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();
  await expectNoPageOverflow(page);
});
