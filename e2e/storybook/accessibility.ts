import { readFileSync } from "node:fs";
import type AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { contrast } from "../support/contrast.ts";

const index = new URL("../../apps/web/build/storybook-static/index.json", import.meta.url);

const entries: Array<{ type: string; id: string }> = Object.values(
  JSON.parse(readFileSync(index, "utf8")).entries,
);

type Audit = Awaited<ReturnType<AxeBuilder["analyze"]>>;

/** Storybook emits storyFinished after the accessibility addon's asynchronous afterEach. */
interface StoryFinished {
  storyId: string;
  status: string;
  reporters: Array<{ type: string; status: string; result: Audit }>;
}

declare global {
  interface Window {
    __STORYBOOK_ADDONS_CHANNEL__?: {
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

    if (result.incomplete?.length) {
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
