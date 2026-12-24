/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import type { FieldControl } from "../../../src/components/ui/field.ts";
import { NumberInput, SettleOnEnter } from "../../../src/components/ui/number-input.ts";
import { numberInputExamples, NumberInputExample } from "./number-input.cases.ts";

const box = (name: string) => HtmlLocator.role("textbox", { name });

const button = (name: string) => HtmlLocator.role("button", { name });

const boxes = Locator.className("isolate");

const numberBox = (index: number) =>
  Locator.make(`number box ${index}`, (root) => boxes.all(root).slice(index, index + 1));

const closedApi = <M>(h: Html.H<M>, field: FieldControl, onChange: (value: number | null) => M) => {
  const options = { field, value: null, onChange };

  // @ts-expect-error: there is no class option.
  NumberInput(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  NumberInput(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  NumberInput(h, { ...options, style: {} });
  // @ts-expect-error: a finished node takes no classes.
  NumberInput(h, options).class("wide");
  // @ts-expect-error: a finished node takes no styles.
  NumberInput(h, options).style({});
  // @ts-expect-error: the field is required, so no input goes unlabelled.
  NumberInput(h, { value: null, onChange });
  // @ts-expect-error: the value is required.
  NumberInput(h, { field, onChange });
  // @ts-expect-error: the change handler is required.
  NumberInput(h, { field, value: null });
  // @ts-expect-error: an empty box is null, not text.
  NumberInput(h, { ...options, value: "" });
  // @ts-expect-error: disabling is the Field's job.
  NumberInput(h, { ...options, disabled: true });
  // @ts-expect-error: numbers have no format.
  NumberInput(h, { ...options, format: {} });
  // @ts-expect-error: every step is a number.
  NumberInput(h, { ...options, step: "any" });
};

/* oxlint-enable fridgedoor/no-library-restyle */

describe("NumberInput", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named and described by the Field and marked invalid by its error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(NumberInputExample, {
        ...numberInputExamples.hint.props,
        error: "Too often",
      });

      scene
        .expectMount(SettleOnEnter({}))
        .expect(box("Days after completion"))
        .toHaveValue("3")
        .expect(box("Days after completion"))
        .toHaveAttributes({ inputmode: "numeric", "aria-invalid": "true" })
        .expect(box("Days after completion"))
        .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/);
    }),
  );

  it.effect("is disabled with its buttons while the Field is", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(NumberInputExample, numberInputExamples.disabled.props);

      scene
        .expectMount(SettleOnEnter({}))
        .expect(box("Minutes"))
        .toBeDisabled()
        .expect(button("Increase Minutes"))
        .toHaveAttribute("aria-disabled", "true");
    }),
  );

  it.effect("names its buttons for the label alone, not Optional, the hint or the error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(NumberInputExample, {
        label: "Sam's stars",
        optional: true,
        hint: "Every 3 days",
        error: "Too often",
      });

      scene
        .expectMount(SettleOnEnter({}))
        .expect(button("Decrease Sam's stars"))
        .toExist()
        .expect(button("Increase Sam's stars"))
        .toExist();
    }),
  );

  it.effect("gives the buttons of two fields distinct names", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(NumberInputExample, numberInputExamples.pair.props);

      scene
        .expectMount(numberBox(0), SettleOnEnter({}))
        .expectMount(numberBox(1), SettleOnEnter({}))
        .expect(button("Decrease Minutes"))
        .toExist()
        .expect(button("Increase Minutes"))
        .toExist()
        .expect(button("Decrease Seconds"))
        .toExist()
        .expect(button("Increase Seconds"))
        .toExist();
    }),
  );
});
