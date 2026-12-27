import { describe, expect, it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { DateNavigatorCases } from "./date-navigator.cases.ts";

describe("DateNavigator", () => {
  it.effect("uses the caller's labels for every period and announces the range", () =>
    Effect.gen(function* () {
      for (const example of [
        DateNavigatorCases.day,
        DateNavigatorCases.week,
        DateNavigatorCases.month,
        DateNavigatorCases.rtl,
      ]) {
        const { component, args } = fromCase(example);
        const scene = yield* HtmlScene.make(component, args);
        const { previousLabel, nextLabel, todayLabel, todayRange } = args;

        scene.expect(HtmlLocator.role("heading", { name: todayRange })).toExist();
        scene
          .expect(
            Locator.and(Locator.attr("aria-live", "polite"), Locator.attr("aria-atomic", "true")),
          )
          .toHaveText(todayRange);

        for (const name of [previousLabel, nextLabel, todayLabel ?? "Today"]) {
          scene.expect(HtmlLocator.role("button", { name })).toHaveAttributes({ type: "button" });
        }
      }
    }),
  );

  it.effect("delivers enabled presses and cancels presses at each boundary", () =>
    Effect.gen(function* () {
      const example = DateNavigatorCases.week;
      const { component, args } = fromCase(example);
      const scene = yield* HtmlScene.make(component, args);
      const { previousLabel, nextLabel, previousRange, todayRange, nextRange } = args;
      const heading = HtmlLocator.role("heading");
      const previous = HtmlLocator.role("button", { name: previousLabel });
      const next = HtmlLocator.role("button", { name: nextLabel });
      const today = HtmlLocator.role("button", { name: "Today" });

      scene.expect(today).toHaveAttributes({ "aria-disabled": "true", disabled: false });
      scene.click(today).expectIgnored();
      expect(scene.defaultPrevented).toBe(true);
      scene.expect(heading).toHaveText(todayRange);

      scene.click(previous).expect(heading).toHaveText(previousRange);
      scene.expect(previous).toHaveAttributes({ "aria-disabled": "true", disabled: false });
      scene.click(previous).expectIgnored();
      expect(scene.defaultPrevented).toBe(true);
      scene.expect(heading).toHaveText(previousRange);

      scene.click(next).expect(heading).toHaveText(todayRange);
      scene.click(next).expect(heading).toHaveText(nextRange);
      scene.expect(next).toHaveAttributes({ "aria-disabled": "true", disabled: false });
      scene.click(next).expectIgnored();
      expect(scene.defaultPrevented).toBe(true);
      scene.expect(heading).toHaveText(nextRange);

      scene.click(today).expect(heading).toHaveText(todayRange);
      scene.expect(previous).toHaveAttributes({ "aria-disabled": false });
      scene.expect(next).toHaveAttributes({ "aria-disabled": false });
    }),
  );
});
