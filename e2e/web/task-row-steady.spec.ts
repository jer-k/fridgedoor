import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { DateValue } from "../../packages/calendar/src/model.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";
import { settledBoard } from "../support/settled-board.ts";

declare global {
  interface Window {
    rowPlaces?: {
      readonly seen: Record<string, Array<string>>;
      readonly lateWhenDone: Array<string>;
      frames: number;
      running: boolean;
    };
  }
}

const today = () => Temporal.Now.plainDateISO("America/Los_Angeles");

/** Each kind of second line: late, only the owner, shared, anyone, and one box per person. */
const chores = [
  { title: "Take out the bins", assignees: ["ada"], completion: "each", days: -1 },
  { title: "Water the herbs", assignees: ["ada"], completion: "each", days: 0 },
  { title: "Set the table", assignees: ["ada", "bea"], completion: "any", days: -1 },
  { title: "Feed the cat", assignees: [], completion: "any", days: 0 },
  { title: "Walk the dog", assignees: ["ada", "bea"], completion: "each", days: -1 },
  { title: "Sweep the porch", assignees: ["ada"], completion: "each", days: 0 },
] as const;

/** The chores to tick. A by-time row names no member until someone is credited. */
const ticked = [
  "Take out the bins",
  "Water the herbs",
  "Set the table",
  "Feed the cat",
  "Walk the dog",
];

async function seed(request: APIRequestContext, origin: string) {
  for (const [id, name] of [
    ["ada", "Ada"],
    ["bea", "Bea"],
  ])
    await expect(
      await request.post(`${origin}/api/members`, { data: { id, name, colour: "#33875e" } }),
    ).toBeOK();

  for (const [position, { title, assignees, completion, days }] of chores.entries())
    await expect(
      await request.post(`${origin}/api/tasks`, {
        data: {
          id: `steady-${position}`,
          title,
          assignees,
          completion,
          position,
          partsOfDay: [],
          schedule: OnceSchedule.make({
            due: DateValue.make({ value: today().add({ days }).toString() }),
          }),
        },
      }),
    ).toBeOK();
}

/** Where every row, title and box is on every animation frame. */
async function record(page: Page) {
  await page.evaluate(() => {
    const recorder: NonNullable<Window["rowPlaces"]> = {
      seen: {},
      lateWhenDone: [],
      frames: 0,
      running: true,
    };

    window.rowPlaces = recorder;

    const sample = () => {
      if (!recorder.running) return;
      recorder.frames += 1;

      for (const row of document.querySelectorAll('[data-part="task-row"]')) {
        const card = row.closest('[data-part="task-section"]');
        const title = row.querySelector('[data-part="task-title"]');

        if (card === null || title === null) continue;

        const from = card.getBoundingClientRect();
        const name = `${card.querySelector("h2, h3")?.textContent}: ${title.textContent}`;

        const place = [row, title]
          .map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();

            return [x - from.x, y - from.y, width, height].map(Math.round).join(" ");
          })
          .join(" / ");

        const seen = (recorder.seen[name] ??= []);

        if (seen.at(-1) !== place) seen.push(place);

        const boxes = [...row.querySelectorAll('[role="checkbox"]')];
        const done = boxes.every((box) => box.getAttribute("aria-checked") === "true");

        if (
          done &&
          /\bLate\b/u.test(row.textContent ?? "") &&
          !recorder.lateWhenDone.includes(name)
        )
          recorder.lateWhenDone.push(name);
      }

      requestAnimationFrame(sample);
    };

    sample();
  });
}

/** Every row that was ever anywhere but where it began. */
async function moved(page: Page) {
  const frames = await page.evaluate(() => window.rowPlaces?.frames ?? 0);
  await expect
    .poll(() => page.evaluate(() => window.rowPlaces?.frames ?? 0))
    .toBeGreaterThan(frames + 30);

  return page.evaluate(() =>
    Object.fromEntries(
      Object.entries(window.rowPlaces?.seen ?? {}).filter(([, places]) => places.length > 1),
    ),
  );
}

for (const { view, text } of [
  { view: "by-person", text: "100%" },
  { view: "by-time-of-day", text: "100%" },
  { view: "by-person", text: "200%" },
]) {
  test(`ticking and undoing moves nothing in the ${view} view at ${text} text @phone`, async ({
    page,
    request,
    emptyHousehold: origin,
  }) => {
    await seed(request, origin);
    const wall = (page.viewportSize()?.width ?? 0) >= 1280 ? "&density=wall" : "";
    await page.goto(`${origin}/tasks?view=${view}${wall}`);
    await page.addStyleTag({ content: `html { font-size: ${text} !important; }` });

    await expect(page.getByRole("button", { name: "Sweep the porch" }).first()).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await record(page);

    for (const box of ticked) {
      const named = (name: RegExp) =>
        page.getByRole("checkbox", { name }).or(page.getByRole("button", { name })).first();

      const mark = named(new RegExp(`^Mark ${box} done( for Ada)?$`, "u"));
      const undo = named(new RegExp(`^Undo ${box}( for (Ada|Bea))?$`, "u"));

      await mark.click();
      await expect(undo).toBeChecked();
      await settledBoard(page);
      expect.soft(await moved(page), `moved while ticking ${box}`).toEqual({});
      const stillLate = await page.evaluate(() => window.rowPlaces?.lateWhenDone);
      expect.soft(stillLate, `"Late" on a finished ${box}`).toEqual([]);

      await undo.click();
      await expect(mark).not.toBeChecked();
      await settledBoard(page);
      expect.soft(await moved(page), `moved while undoing ${box}`).toEqual({});
    }
  });
}
