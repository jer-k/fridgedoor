import { describe, expect, it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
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

      scene.expect(today).toBeDisabled();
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

  it.effect("opens the calendar action and jumps to the chosen range", () =>
    Effect.gen(function* () {
      const { args } = fromCase(DateNavigatorCases.month);
      const play = yield* HtmlPlay.fromCase(DateNavigatorCases.month);
      const dialog = HtmlLocator.role("dialog", { name: "Jump to date" });

      yield* play.click(HtmlLocator.role("button", { name: "Jump to date" }));
      yield* play.expect(dialog).toExist();
      yield* play.click(HtmlLocator.role("button", { name: args.nextRange }));
      yield* play.expect(dialog).toBeAbsent();
      yield* play.expect(HtmlLocator.role("heading", { name: args.nextRange })).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps every calendar action unavailable while the date loads", () =>
    Effect.gen(function* () {
      const { component, args } = fromCase(DateNavigatorCases.loading);
      const scene = yield* HtmlScene.make(component, args);

      scene.expect(Locator.attr("aria-live", "polite")).toBeAbsent();
      scene.expect(HtmlLocator.role("heading", { name: args.todayRange })).toExist();

      for (const name of [args.previousLabel, args.nextLabel, "Jump to date"]) {
        scene
          .expect(HtmlLocator.role("button", { name }))
          .toHaveAttributes({ "aria-disabled": "true", disabled: false });
      }

      scene.expect(HtmlLocator.role("button", { name: "Today" })).toBeDisabled();
    }),
  );
});
