/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { FieldPopupControl } from "../../../src/components/ui/field.ts";
import { TrackPickerRoot } from "../../../src/components/ui/internal/picker-box.ts";
import { TimeInput } from "../../../src/components/ui/time-input.ts";
import { timeInputExamples, TimeInputExample } from "./time-input.cases.ts";

const box = (name: string) => HtmlLocator.role("textbox", { name });

const opener = (name: string) => HtmlLocator.role("button", { name: `Choose time for ${name}` });

const closedApi = <M>(
  h: Html.H<M>,
  field: FieldPopupControl<M>,
  onChange: (value: string | null) => M,
) => {
  const options = { field, value: null, onChange };

  // @ts-expect-error: there is no class option.
  TimeInput(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  TimeInput(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  TimeInput(h, { ...options, style: {} });
  // @ts-expect-error: a finished node takes no classes.
  TimeInput(h, options).class("wide");
  // @ts-expect-error: a finished node takes no styles.
  TimeInput(h, options).style({});
  // @ts-expect-error: the field is required, so no box goes unlabelled.
  TimeInput(h, { value: null, onChange });
  // @ts-expect-error: the change handler is required.
  TimeInput(h, { field, value: null });
  // @ts-expect-error: a time is plain text, never a Date.
  TimeInput(h, { ...options, value: new Date(0) });
  // @ts-expect-error: the caller does not own the popup.
  TimeInput(h, { ...options, open: true });
  // @ts-expect-error: there are no seconds.
  TimeInput(h, { ...options, seconds: true });
  // @ts-expect-error: there are no limits.
  TimeInput(h, { ...options, min: "09:00" });
  // @ts-expect-error: the step is not an option.
  TimeInput(h, { ...options, step: 15 });
  // @ts-expect-error: disabling is the Field's job.
  TimeInput(h, { ...options, disabled: true });
};

/* oxlint-enable fridgedoor/no-library-restyle */

describe("TimeInput", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named and described by the Field and marked invalid by its error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TimeInputExample, {
        ...timeInputExamples.hint.props,
        error: "Too late",
      });

      scene
        .expectMount(TrackPickerRoot({}))
        .expect(box("Dinner time"))
        .toHaveValue("6:30 PM")
        .expect(box("Dinner time"))
        .toHaveAttribute("aria-invalid", "true")
        .expect(box("Dinner time"))
        .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/)
        .expect(opener("Dinner time"))
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": "false" });
    }),
  );

  for (const [key, label, shown] of [
    ["british", "Dinner time", "18:30"],
    ["midnight", "Screen dims at", "12:00 AM"],
    ["noon", "Lunch time", "12:00 PM"],
    ["oddMinute", "School bus", "7:42 AM"],
    ["seconds", "Imported time", "9:30 AM"],
    ["unreadable", "Broken time", ""],
  ] as const) {
    it.effect(`writes the ${key} time`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(TimeInputExample, timeInputExamples[key].props);

        scene
          .expectMount(TrackPickerRoot({}))
          .expect(box(label))
          .toHaveValue(shown);
      }),
    );
  }

  it.effect("is disabled with its button while the Field is", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TimeInputExample, timeInputExamples.disabled.props);

      scene
        .expectMount(TrackPickerRoot({}))
        .expect(box("Dinner time"))
        .toBeDisabled()
        .expect(opener("Dinner time"))
        .toBeDisabled();
    }),
  );
});
