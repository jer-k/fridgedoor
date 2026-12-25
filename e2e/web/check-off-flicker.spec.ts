import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { TodayLayout } from "../../packages/domain/src/displays.ts";
import { MemberRewards } from "../../packages/domain/src/rewards.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { test } from "../support/isolated-household.ts";

test.use({ locale: "en-US", timezoneId: "Pacific/Honolulu", hasTouch: true });

const member = { id: "ada", name: "Ada", colour: "#27634c" };

const first = "Make the bed";

const reward = { id: "film", name: "Pick a film", starCost: 3 };

/** What one animation frame showed of a part of the page. */
interface Shown {
  readonly top: number;
  readonly height: number;
  readonly text: string;
}

type Frame = Readonly<Record<string, Shown | null>>;

interface Recorder {
  frames: Array<Frame>;
  running: boolean;
}

declare global {
  interface Window {
    checkOffRecorder?: Recorder;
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

  const created = await request.post(`${origin}/api/rewards`, { data: reward });
  await expect(created).toBeOK();
  const account = `${origin}/api/member-rewards/${member.id}`;

  const { goalVersion } = Schema.decodeUnknownSync(MemberRewards)(
    await (await request.get(account)).json(),
  );

  const { version } = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
    await created.json(),
  );

  await expect(
    await request.put(`${account}/goal`, {
      data: { goalVersion, reward: { id: reward.id, version } },
    }),
  ).toBeOK();
}

/** Delay every API answer, and count the ones still on their way. */
async function slowAnswers(page: Page) {
  const pending = { count: 0 };

  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/changes") return route.continue();
    pending.count += 1;

    await new Promise((resolve) => setTimeout(resolve, 180));

    try {
      await route.fulfill({ response: await route.fetch() });
    } finally {
      pending.count -= 1;
    }
  });

  return pending;
}

/** Sample the place, size and visible words of each part on every animation frame. */
async function record(page: Page, parts: Readonly<Record<string, string>>) {
  await page.evaluate((selectors) => {
    const recorder: Recorder = { frames: [], running: true };
    window.checkOffRecorder = recorder;

    const words = (element: Element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const shown: Array<string> = [];

      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const parent = node.parentElement;

        if (parent !== null && getComputedStyle(parent).visibility !== "hidden")
          shown.push(node.textContent?.trim() ?? "");
      }

      return shown.filter(Boolean).join(" | ");
    };

    const sample = () => {
      if (!recorder.running) return;

      recorder.frames.push(
        Object.fromEntries(
          Object.entries(selectors).map(([name, selector]) => {
            const element = document.querySelector(selector);

            if (element === null) return [name, null];
            const { top, height } = element.getBoundingClientRect();

            return [
              name,
              {
                top: Math.round(top + window.scrollY),
                height: Math.round(height),
                text: words(element),
              },
            ];
          }),
        ),
      );

      requestAnimationFrame(sample);
    };

    sample();
  }, parts);
}

/** Wait until no answer is on its way and the page has stopped changing, then stop recording. */
async function recorded(page: Page, pending: { readonly count: number }) {
  await expect
    .poll(async () => {
      if (pending.count > 0) return false;

      return page.evaluate(() => {
        const frames = window.checkOffRecorder?.frames ?? [];

        return (
          frames.length > 30 && new Set(frames.slice(-30).map((f) => JSON.stringify(f))).size === 1
        );
      });
    })
    .toBe(true);

  return page.evaluate(() => {
    const recorder = window.checkOffRecorder;

    if (recorder === undefined) throw new Error("Expected a recording");
    recorder.running = false;

    return recorder.frames;
  });
}

/** The values a part went through, one entry for each change. A missing part reads as null. */
function changes(frames: ReadonlyArray<Frame>, part: string, key: keyof Shown) {
  const values = frames.map((frame) => frame[part]?.[key] ?? null);

  return values.filter((value, index) => index === 0 || value !== values[index - 1]);
}

const wallQuery = (page: Page) => ((page.viewportSize()?.width ?? 0) >= 1280 ? "density=wall" : "");

test("My routine changes only what a check-off changes @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await seed(request, origin);
  const pending = await slowAnswers(page);
  await page.goto(`${origin}/tasks?${wallQuery(page)}`);
  await page.getByRole("tab", { name: "My routine" }).click();
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  await routine.getByRole("button", { name: member.name, exact: true }).click();
  const mark = routine.getByRole("button", { name: `Mark done: ${first}` });
  const undo = routine.getByRole("button", { name: new RegExp(`^Undo ${first}`, "u") });
  await expect(mark).toBeEnabled();
  await expect(routine.getByRole("progressbar", { name: /Stars toward/u })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const parts = {
    progress: ".routine-progress",
    current: ".routine-current",
    streaks: ".task-streaks",
    rewards: ".rewards-progress",
  };

  for (const { button, settled } of [
    { button: mark, settled: undo },
    { button: undo, settled: mark },
  ]) {
    await record(page, parts);
    await button.tap();
    await expect(settled).toBeEnabled();
    const frames = await recorded(page, pending);

    for (const still of ["progress", "current"])
      expect(changes(frames, still, "top"), `${still} stays put`).toHaveLength(1);

    for (const below of ["streaks", "rewards"]) {
      expect(changes(frames, below, "top"), `${below} moves once, for the step`).toHaveLength(2);
      expect(changes(frames, below, "height"), `${below} keeps its size`).toHaveLength(1);
    }

    expect(changes(frames, "rewards", "text"), "rewards stay on screen").toHaveLength(1);
    const streaks = changes(frames, "streaks", "text");
    expect(streaks, "streaks change in place").toHaveLength(2);

    for (const text of streaks) expect(text).toContain("Current");
  }
});

test("Today keeps its cards still through a check-off @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await seed(request, origin);
  const pending = await slowAnswers(page);
  const url = `${origin}/today?member=${member.id}&${wallQuery(page)}`;
  await page.goto(url);
  await expect(page.getByRole("checkbox", { name: new RegExp(first, "u") })).toBeEnabled();

  const id = await page.evaluate(() => localStorage.getItem("fridgedoor.display-id"));
  const endpoint = `${origin}/api/displays/${id}/today-layout`;

  const layout = Schema.decodeUnknownSync(TodayLayout)(await (await request.get(endpoint)).json());

  await expect(
    await request.put(endpoint, {
      data: {
        version: layout.version,
        widgets: layout.widgets.map((widget) =>
          widget.id === "rewards-progress" ? { ...widget, visible: true } : widget,
        ),
      },
    }),
  ).toBeOK();
  await page.goto(url);

  const box = page.getByRole("checkbox", { name: new RegExp(first, "u") });
  await expect(box).toBeEnabled();
  await expect(page.getByRole("progressbar", { name: /Stars toward/u })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const parts = { chores: ".today-chores", rewards: ".rewards-progress" };

  for (const checked of [true, false]) {
    await record(page, parts);
    await box.click();
    await expect(box).toBeChecked({ checked });
    const frames = await recorded(page, pending);

    for (const part of ["chores", "rewards"]) {
      expect(changes(frames, part, "top"), `${part} stays put`).toHaveLength(1);
      expect(changes(frames, part, "height"), `${part} keeps its size`).toHaveLength(1);
    }

    expect(changes(frames, "rewards", "text"), "rewards stay on screen").toHaveLength(1);
  }
});

test("Streaks update in place after a check-off on another device @phone", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await seed(request, origin);
  const pending = await slowAnswers(page);
  await page.goto(`${origin}/tasks?${wallQuery(page)}`);
  await page.getByRole("tab", { name: "Streaks" }).click();
  const streaks = page.getByRole("region", { name: "Household chore streaks" });
  await expect(streaks).toContainText("Not yet");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const target = { taskId: "step-0", occurrenceKey: "once", partOfDay: null, memberId: member.id };
  const completions = `${origin}/api/task-completions`;

  for (const done of [true, false]) {
    await record(page, { streaks: ".task-streaks" });

    await expect(
      done
        ? await request.put(`${completions}?timeZone=Pacific%2FHonolulu`, {
            data: { ...target, status: "done" },
          })
        : await request.delete(completions, {
            params: {
              taskId: target.taskId,
              occurrenceKey: target.occurrenceKey,
              memberId: member.id,
              timeZone: "Pacific/Honolulu",
            },
          }),
    ).toBeOK();
    await expect(streaks).toContainText(done ? "Qualified" : "Not yet");
    const frames = await recorded(page, pending);
    expect(changes(frames, "streaks", "top")).toHaveLength(1);
    expect(changes(frames, "streaks", "height")).toHaveLength(1);
    const text = changes(frames, "streaks", "text");
    expect(text, "numbers change in place").toHaveLength(2);

    for (const value of text) expect(value).toContain("Current");
  }
});
