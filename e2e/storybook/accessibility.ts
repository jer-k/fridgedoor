import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { contrast } from "../support/contrast.ts";

const index = new URL("../../apps/web/build/storybook-static/index.json", import.meta.url);

const entries: Array<{ type: string; id: string }> = Object.values(
  JSON.parse(readFileSync(index, "utf8")).entries,
);

type Audit = Awaited<ReturnType<AxeBuilder["analyze"]>>;

type Target = Audit["incomplete"][number]["nodes"][number]["target"];

const reviewed: Record<string, Record<string, Target[]>> = JSON.parse(
  readFileSync(new URL("./reviewed-incomplete.json", import.meta.url), "utf8"),
);

/** Storybook emits storyFinished after the accessibility addon's asynchronous afterEach. */
interface StoryFinished {
  storyId: string;
  status: string;
  reporters: Array<{ type: string; status: string; result: Audit }>;
}

declare global {
  interface Window {
    __STORYBOOK_ADDONS_CHANNEL__?: {
      last(event: "storyArgsUpdated"): [{ args: { preset?: string } }] | undefined;
      last(event: "storyFinished"): [StoryFinished] | undefined;
      last(event: "storyErrored"): [{ title: string; description: string }] | undefined;
      last(event: "storyThrewException"): [{ message: string }] | undefined;
    };
  }
}

for (const { type, id } of entries) {
  if (type !== "story") continue;

  test(id, async ({ page }, info) => {
    const wall = info.project.name === "wall";
    const theme = wall ? "dark" : "light";
    const globals = wall ? "theme:dark;density:wall" : "theme:light;density:standard";
    const errors: string[] = [];

    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/iframe.html?viewMode=story&id=${encodeURIComponent(id)}&globals=${globals}`);

    const finished = await page.waitForFunction(() => {
      const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
      const error = channel?.last("storyErrored")?.[0];

      if (error) throw new Error(`${error.title}: ${error.description}`);

      const exception = channel?.last("storyThrewException")?.[0];

      if (exception) throw new Error(exception.message);

      const event = channel?.last("storyFinished")?.[0];

      if (!event) return;

      const report = event.reporters.find((entry) => entry.type === "a11y");

      return {
        storyId: event.storyId,
        status: event.status,
        audit: report?.status,
        violations: report?.result.violations,
        incomplete: report?.result.incomplete,
      };
    });

    const result = await finished.jsonValue();

    if (!result) throw new Error(`Missing Storybook result for ${id}`);

    expect(result.storyId).toBe(id);
    const story = page.locator("#storybook-root .effect-story");

    await expect(story).toHaveAttribute("data-theme", theme);
    await expect(story.locator(":scope > *").first()).toBeAttached();

    if (!Array.isArray(result.incomplete)) throw new Error("Missing axe incomplete results");

    if (result.incomplete.length) {
      info.annotations.push({
        type: "Manual review",
        description: result.incomplete.map((rule) => rule.id).join(", "),
      });
      await info.attach("Needs manual review", {
        body: JSON.stringify(result.incomplete, null, 2),
        contentType: "application/json",
      });
    }

    expect(result.violations, "Expected an axe report with no violations").toEqual([]);
    expect(result.audit).toBe("passed");
    expect(result.status).toBe("success");

    if (result.incomplete.length) {
      const baseline = reviewed[`${info.project.name}/${id}`];

      const unreviewed = result.incomplete.flatMap((rule) => {
        const targets = baseline?.[rule.id] ?? [];

        if (!rule.nodes.length) throw new Error(`Missing axe targets for ${rule.id}`);

        return rule.nodes
          .filter((node) => !targets.some((target) => isDeepStrictEqual(target, node.target)))
          .map((node) => ({ rule: rule.id, target: node.target }));
      });

      expect(
        unreviewed,
        "New inconclusive axe findings. See Needs manual review and docs/ci.md",
      ).toEqual([]);
    }

    if (id === "app-components-time-grid--time-grid" && !wall) {
      const day = story.getByRole("region", { name: "Calendar day schedule", exact: true });

      const count = day
        .getByRole("button", { name: /^4 events,/u })
        .getByText("4 events", { exact: true });

      await page.setViewportSize({ width: 320, height: 844 });
      await expect(count).toBeVisible();
      expect(
        (await contrast(count)).ratio,
        "Grouped events against the count background",
      ).toBeGreaterThanOrEqual(4.5);

      await page.setViewportSize({ width: 430, height: 844 });
      const event = day.getByRole("button", { name: /, Garden club$/u });
      const title = event.locator('[data-part="event-title"]');

      await expect(title).toBeVisible();
      await expect(title).toHaveText("Garden club");
      const { ratio } = await contrast(title, '[data-part="event-interval"]');

      expect(ratio, "Garden club against the event background").toBeGreaterThanOrEqual(4.5);
    }

    if (id === "app-components-month-grid--month-grid" && wall) {
      const calendar = story.getByRole("region", { name: "Family calendar" });

      for (const arrow of ["←", "→"]) {
        const { ratio } = await contrast(calendar.getByText(arrow, { exact: true }), "button");
        expect(ratio, "Continuation arrow against the event background").toBeGreaterThanOrEqual(
          4.5,
        );
      }

      const counts = story.getByRole("region", { name: "Schedule counts" });
      const day = counts.getByRole("button", { name: "Wednesday, April 8, 2026, 4 events" });
      const { ratio } = await contrast(day.getByText("4", { exact: true }));
      expect(ratio, "Event count against its background").toBeGreaterThanOrEqual(4.5);
    }

    if (id === "app-components-ui-tabs--tabs") {
      const strip = story.getByRole("tablist", { name: "Plans" });

      for (const tab of await strip.getByRole("tab").all()) {
        const { ratio } = await contrast(tab, ".effect-story");
        expect(ratio, "Scrolling tab label against the story canvas").toBeGreaterThanOrEqual(4.5);
      }
    }

    if (id === "app-components-ui-textarea--textarea" || id === "library-overview--overview") {
      const list = story.getByRole("textbox", { name: "Pasted items", exact: true });
      const { ratio } = await contrast(list);
      expect(ratio, "Pasted text against the field background").toBeGreaterThanOrEqual(4.5);
    }

    if (id === "components-carousel--photos") {
      const numbers = story.getByRole("tablist", { name: "Choose photo" }).getByRole("tab");
      await expect(numbers).toHaveText(["1", "2", "3", "4", "5", "6"]);

      for (const number of await numbers.all()) {
        const { ratio } = await contrast(number, ".effect-story");
        expect(ratio, "Carousel number against the story canvas").toBeGreaterThanOrEqual(4.5);
      }
    }

    await expect(page.locator("body")).not.toContainClass("sb-show-errordisplay");
    expect(errors).toEqual([]);
  });
}
