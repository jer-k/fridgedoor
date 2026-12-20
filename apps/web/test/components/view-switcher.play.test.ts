import { describe, expect, it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ViewSwitcherCases, ViewSwitcherExampleEvents } from "./view-switcher.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

describe("ViewSwitcher", () => {
  it.effect("names its group and gives the selected view the tab stop", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ViewSwitcherCases.standard);

      yield* play.expect(HtmlLocator.role("radiogroup", { name: "Calendar view" })).toExist();
      yield* play.expect(HtmlLocator.role("radio")).toHaveCount(5);

      for (const name of ["Agenda", "Day", "Week", "Month", "People"]) {
        const checked = name === "Week";
        yield* play.expect(radio(name)).toHaveAttributes({
          "aria-checked": String(checked),
          tabindex: checked ? "0" : "-1",
          type: "button",
        });
      }
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("forwards keyboard and button picks to the parent", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ViewSwitcherCases.standard);
      const week = radio("Week");
      const month = radio("Month");
      const agenda = radio("Agenda");

      yield* play.focus(week);
      yield* play.press("ArrowRight");
      yield* play.expect(month).toBeFocused();
      yield* play.expect(month).toHaveAttribute("aria-checked", "true");
      yield* play.expect(week).toHaveAttribute("aria-checked", "false");

      yield* play.click(agenda);
      yield* play.expect(agenda).toHaveAttributes({ "aria-checked": "true", tabindex: "0" });
      yield* play.click(agenda);
      expect(play.root.emitted).toEqual([
        ViewSwitcherExampleEvents.Picked({ view: "month" }),
        ViewSwitcherExampleEvents.Picked({ view: "agenda" }),
      ]);
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps the selection controlled by the parent value", () =>
    Effect.gen(function* () {
      const { component, args } = fromCase(ViewSwitcherCases.held);
      const play = yield* HtmlPlay.make(component, args);
      const day = radio("Day");
      const week = radio("Week");

      yield* play
        .expect(HtmlLocator.role("radiogroup", { name: "Household calendar view" }))
        .toExist();
      yield* play.click(week);
      expect(play.root.emitted).toEqual([ViewSwitcherExampleEvents.Picked({ view: "week" })]);
      yield* play.expect(day).toHaveAttribute("aria-checked", "true");
      yield* play.expect(week).toHaveAttribute("aria-checked", "false");

      play.root.setProps({
        ...args,
        initialView: "week",
        label: " ",
      });
      yield* play.expect(day).toHaveAttribute("aria-checked", "false");
      yield* play.expect(week).toHaveAttributes({ "aria-checked": "true", tabindex: "0" });
      yield* play.expect(HtmlLocator.role("radiogroup", { name: "Calendar view" })).toExist();
      expect(play.root.emitted).toHaveLength(1);
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
