/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { FieldControl } from "../../../src/components/ui/field.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import { SwitchExample, switchExamples, SwitchShowcase } from "./switch.cases.ts";

const control = (name = "Remind me") => HtmlLocator.role("switch", { name });

const closedApi = <M>(h: Html.H<M>, field: FieldControl, onToggle: (checked: boolean) => M) => {
  Switch(h, { field, checked: true, onToggle });
  // @ts-expect-error: a switch only comes from a Field.
  Switch(h, { checked: true, onToggle });
  // @ts-expect-error: the caller owns `checked`.
  Switch(h, { field, onToggle });
  // @ts-expect-error: a press needs somewhere to go.
  Switch(h, { field, checked: true });
  // @ts-expect-error: Field draws the label.
  Switch(h, { field, checked: true, onToggle, label: "Remind me" });
  // @ts-expect-error: density tokens size it.
  Switch(h, { field, checked: true, onToggle, size: "large" });
  // @ts-expect-error: there is no class option.
  Switch(h, { field, checked: true, onToggle, class: "wide" });
  // @ts-expect-error: there is no className option.
  Switch(h, { field, checked: true, onToggle, className: "wide" });
  // @ts-expect-error: there is no style option.
  Switch(h, { field, checked: true, onToggle, style: { inlineSize: "4rem" } });
  // @ts-expect-error: there is no pending state.
  Switch(h, { field, checked: true, onToggle, pending: true });
  // @ts-expect-error: a finished element takes no classes.
  Switch(h, { field, checked: true, onToggle }).class("wide");
};

describe("Switch", () => {
  it("keeps a closed API", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a switch named by the Field's label", () =>
    Effect.gen(function* () {
      const on = yield* HtmlScene.make(SwitchExample, switchExamples.on.props);

      on.expect(control()).toHaveAttribute("aria-checked", "true");

      const off = yield* HtmlScene.make(SwitchExample, switchExamples.off.props);

      off.expect(control()).toHaveAttribute("aria-checked", "false");
    }),
  );

  it.effect("sends one message for each press, on the switch or its label", () =>
    Effect.gen(function* () {
      const made = yield* HtmlScene.make(SwitchExample, switchExamples.off.props);

      made.click(control());
      made.expect(control()).toHaveAttribute("aria-checked", "true");
      made.expect(HtmlLocator.role("status")).toHaveText("On. Presses: 1");
    }),
  );

  it.effect("shows the true state when the caller refuses", () =>
    Effect.gen(function* () {
      const made = yield* HtmlScene.make(SwitchExample, switchExamples.refused.props);

      made.click(control());
      made.expect(control()).toHaveAttribute("aria-checked", "false");
      made.expect(HtmlLocator.role("status")).toHaveText("Off. Presses: 1");
    }),
  );

  it.effect("is described by its hint and error, and marked invalid", () =>
    Effect.gen(function* () {
      const hint = yield* HtmlScene.make(SwitchExample, switchExamples.hint.props);

      hint.expect(control()).toHaveAttribute("aria-describedby", /description/);

      const error = yield* HtmlScene.make(SwitchExample, switchExamples.error.props);

      error.expect(control()).toHaveAttribute("aria-describedby", /error/);
      error.expect(control()).toHaveAttribute("aria-invalid", "true");
    }),
  );

  it.effect("sends nothing while disabled", () =>
    Effect.gen(function* () {
      const made = yield* HtmlScene.make(SwitchExample, switchExamples.disabledOff.props);

      made.expect(control()).toBeDisabled();
      expect(() => made.click(control())).toThrow();
      made.expect(HtmlLocator.role("status")).toHaveText("Off. Presses: 0");
    }),
  );

  it.effect("draws the showcase", () =>
    Effect.gen(function* () {
      const made = yield* HtmlScene.make(SwitchShowcase, {});

      made.click(control("Bin night"));
      made.expect(control("Bin night")).toHaveAttribute("aria-checked", "true");
    }),
  );
});
