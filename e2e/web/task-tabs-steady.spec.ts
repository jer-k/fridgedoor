import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";
import { settledBoard } from "../support/settled-board.ts";

test.use({ locale: "en-US", timezoneId: "Pacific/Honolulu", hasTouch: true });

const member = { id: "ada", name: "Ada", colour: "#27634c" };

const first = "Make the bed";

const controls = [
  "[role=tab]",
  "[data-part=task-header] h1",
  "[data-part=task-header] button",
  ".task-view-picker button",
  ".routine-person button",
  "[role=checkbox]",
  "button[aria-label^='Actions for']",
].join(", ");

/** The opacity each control was drawn with, through its ancestors, and whether it looked off. */
type Looks = Record<string, ReadonlyArray<string>>;

declare global {
  interface Window {
    controlLooks?: { seen: Record<string, Array<string>>; frames: number; running: boolean };
  }
}

async function seed(request: APIRequestContext, origin: string) {
  await expect(await request.post(`${origin}/api/members`, { data: member })).toBeOK();

  for (const [position, title] of [first, "Brush teeth", "Feed the cat"].entries())
    await expect(
      await request.post(`${origin}/api/tasks`, {
        data: {
          id: `step-${position}`,
          title,
          assignees: [member.id],
          completion: "each",
          position,
          partsOfDay: [],
          schedule: OnceSchedule.make({}),
        },
      }),
    ).toBeOK();
}

async function slowWrites(page: Page, delay: number) {
  const pending = { count: 0 };

  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());

    if (pathname === "/api/changes") return route.continue();
    pending.count += 1;
    const wait = route.request().method() === "GET" ? 180 : delay;
    await new Promise((resolve) => setTimeout(resolve, wait));

    try {
      await route.fulfill({ response: await route.fetch() });
    } finally {
      pending.count -= 1;
    }
  });

  return pending;
}

/** Look at every tab, header, box and row menu control on every animation frame. */
async function record(page: Page) {
  await page.evaluate((selector) => {
    const recorder: NonNullable<Window["controlLooks"]> = { seen: {}, frames: 0, running: true };
    window.controlLooks = recorder;

    const sample = () => {
      if (!recorder.running) return;
      recorder.frames += 1;

      for (const element of document.querySelectorAll(selector)) {
        let opacity = 1;

        for (let node: Element | null = element; node !== null; node = node.parentElement)
          opacity *= Number(getComputedStyle(node).opacity);

        const off =
          element.matches(":disabled") || element.getAttribute("aria-disabled") === "true";

        const name = element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "";
        const look = `${opacity}${off ? " off" : ""}`;
        const seen = (recorder.seen[name] ??= []);

        if (seen.at(-1) !== look) seen.push(look);
      }

      requestAnimationFrame(sample);
    };

    sample();
  }, controls);
}

/** Every control that was ever anything but solid and on, once the save has fully landed. */
async function faded(page: Page, pending: { readonly count: number }): Promise<Looks> {
  await expect.poll(() => pending.count).toBe(0);
  const frames = await page.evaluate(() => window.controlLooks?.frames ?? 0);
  await expect
    .poll(() => page.evaluate(() => window.controlLooks?.frames ?? 0))
    .toBeGreaterThan(frames + 10);

  return page.evaluate(() => {
    const recorder = window.controlLooks;

    if (recorder === undefined) throw new Error("Expected a recording");
    recorder.running = false;

    return Object.fromEntries(
      Object.entries(recorder.seen).filter(([, looks]) => looks.join() !== "1"),
    );
  });
}

const wallQuery = (page: Page) => ((page.viewportSize()?.width ?? 0) >= 1280 ? "density=wall" : "");

for (const answer of [180, 1000]) {
  test(`Board tabs and header stay solid through a check-off, ${answer} ms save @phone`, async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    await seed(request, origin);
    const pending = await slowWrites(page, answer);
    await page.goto(`${origin}/tasks?${wallQuery(page)}`);
    const mark = page.getByRole("checkbox", { name: `Mark ${first} done for Ada` });
    const undo = page.getByRole("checkbox", { name: `Undo ${first} for Ada` });
    await expect(mark).toBeEnabled();

    for (const { step, button, settled } of [
      { step: "check-off", button: mark, settled: undo },
      { step: "undo", button: undo, settled: mark },
    ]) {
      await record(page);
      await button.tap();
      await expect(settled).toBeEnabled();
      await settledBoard(page);
      expect.soft(await faded(page, pending), `faded during the ${step}`).toEqual({});
    }
  });

  test(`My routine tabs and header stay solid through a check-off, ${answer} ms save @phone`, async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    await seed(request, origin);
    const pending = await slowWrites(page, answer);
    await page.goto(`${origin}/tasks?${wallQuery(page)}`);
    await page.getByRole("tab", { name: "My routine" }).click();
    const routine = page.getByRole("tabpanel", { name: "My routine" });
    await routine.getByRole("button", { name: member.name, exact: true }).click();
    const mark = routine.getByRole("button", { name: `Mark done: ${first}` });
    const undo = routine.getByRole("button", { name: new RegExp(`^Undo ${first}`, "u") });
    await expect(mark).toBeEnabled();

    for (const { step, button, settled } of [
      { step: "check-off", button: mark, settled: undo },
      { step: "undo", button: undo, settled: mark },
    ]) {
      await record(page);
      await button.tap();
      await expect(settled).toBeEnabled();
      expect.soft(await faded(page, pending), `faded during the ${step}`).toEqual({});
    }
  });
}

/** Acts, then records until the write is answered and the board has been read again. */
async function throughSave(
  page: Page,
  pending: { readonly count: number },
  act: () => Promise<void>,
) {
  await record(page);
  const written = page.waitForResponse((response) => response.request().method() !== "GET");
  await act();
  await written;
  await page.waitForResponse((response) => response.url().includes("/api/task-occurrences?"));

  return faded(page, pending);
}

test("Board boxes and row menus stay solid through a tick, an undo and a move @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await seed(request, origin);
  const pending = await slowWrites(page, 300);
  await page.goto(`${origin}/tasks?${wallQuery(page)}`);
  const mark = page.getByRole("checkbox", { name: `Mark ${first} done for Ada` });
  const undo = page.getByRole("checkbox", { name: `Undo ${first} for Ada` });
  await expect(mark).toBeEnabled();

  expect
    .soft(await throughSave(page, pending, () => mark.tap()), "faded during the tick")
    .toEqual({});
  await settledBoard(page);

  expect
    .soft(await throughSave(page, pending, () => undo.tap()), "faded during the undo")
    .toEqual({});
  await settledBoard(page);

  await page.getByRole("button", { name: new RegExp(`^Actions for ${first}`, "u") }).tap();
  const down = page.getByRole("menuitem", { name: "Move down" });
  await expect(down).toBeEnabled();
  expect
    .soft(await throughSave(page, pending, () => down.tap()), "faded during the move")
    .toEqual({});
});

/** Opens Ada's routine and checks off the first step, holding its save until `finish`. */
async function duringStepSave(
  page: Page,
  request: APIRequestContext,
  origin: string,
  answer: "saves" | "fails",
) {
  await seed(request, origin);
  const held = Promise.withResolvers<void>();

  await page.route("**/api/task-completions?*", async (route) => {
    await held.promise;

    if (answer === "fails") await route.abort();
    else await route.continue();
  });
  await page.goto(`${origin}/tasks?${wallQuery(page)}`);
  await page.getByRole("tab", { name: "My routine" }).click();
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  await routine.getByRole("button", { name: member.name, exact: true }).click();
  await routine.getByRole("button", { name: `Mark done: ${first}` }).tap();
  await expect(routine.getByText("Saving your step…")).toBeAttached();

  return { routine, finish: () => held.resolve() };
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test("a tab tapped during a step save opens once it saves @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { routine, finish } = await duringStepSave(page, request, origin, "saves");
  await tab(page, "Board").tap();
  await tab(page, "Streaks").tap();
  await expect(routine.getByText("Opening Streaks once your step is saved.")).toBeAttached();
  await expect(tab(page, "My routine")).toHaveAttribute("aria-selected", "true");
  finish();
  await expect(tab(page, "Streaks")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Household chore streaks" })).toBeVisible();
});

test("a tap on My routine forgets the tab tapped before it @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { routine, finish } = await duringStepSave(page, request, origin, "saves");
  await tab(page, "Streaks").tap();
  await tab(page, "My routine").tap();
  await expect(routine.getByText("Saving your step…")).toBeAttached();
  finish();
  await expect(
    routine.getByRole("button", { name: new RegExp(`^Undo ${first}`, "u") }),
  ).toBeEnabled();
  await expect(tab(page, "My routine")).toHaveAttribute("aria-selected", "true");
});

test("a failed step save stays on My routine with its error @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { routine, finish } = await duringStepSave(page, request, origin, "fails");
  await tab(page, "Streaks").tap();
  finish();
  await expect(routine.getByText("Couldn’t confirm that change.")).toBeVisible();
  await expect(tab(page, "My routine")).toHaveAttribute("aria-selected", "true");
});

test("a change of person during a step save focuses the picker @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { routine, finish } = await duringStepSave(page, request, origin, "saves");
  await routine.getByRole("button", { name: "Change person" }).press("Enter");
  await expect(routine.getByText("Changing person once your step is saved.")).toBeAttached();
  finish();
  await expect(routine.getByRole("heading", { name: "Whose routine?" })).toBeFocused();
});

test("a late change of person leaves focus where it moved to @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { routine, finish } = await duringStepSave(page, request, origin, "saves");
  await routine.getByRole("button", { name: "Change person" }).press("Enter");
  const addTask = page.getByRole("button", { name: "Add task" });
  await addTask.focus();
  finish();
  await expect(routine.getByRole("heading", { name: "Whose routine?" })).toBeVisible();
  await expect(addTask).toBeFocused();
});
