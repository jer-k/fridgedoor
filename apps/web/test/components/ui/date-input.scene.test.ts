/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { DateInput } from "../../../src/components/ui/date-input.ts";
import type { FieldPopupControl } from "../../../src/components/ui/field.ts";
import { TrackPickerRoot } from "../../../src/components/ui/internal/picker-box.ts";
import { dateInputExamples, DateInputExample } from "./date-input.cases.ts";

const box = (name: string) => HtmlLocator.role("textbox", { name });

const opener = (name: string) => HtmlLocator.role("button", { name: `Choose date for ${name}` });

const closedApi = <M>(
  h: Html.H<M>,
  field: FieldPopupControl<M>,
  onChange: (value: string | null) => M,
) => {
  const options = {
    draft: { text: null, attempted: false },
    onDraft: () => onChange(null),
    field,
    value: null,
    today: "2026-12-22",
    onChange,
  };

  // @ts-expect-error: there is no class option.
  DateInput(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  DateInput(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  DateInput(h, { ...options, style: {} });
  // @ts-expect-error: a finished node takes no classes.
  DateInput(h, options).class("wide");
  // @ts-expect-error: a finished node takes no styles.
  DateInput(h, options).style({});
  // @ts-expect-error: the field is required, so no box goes unlabelled.
  DateInput(h, { value: null, today: "2026-12-22", onChange });
  // @ts-expect-error: today is required, since the component reads no clock.
  DateInput(h, { field, value: null, onChange });
  // @ts-expect-error: the change handler is required.
  DateInput(h, { field, value: null, today: "2026-12-22" });
  // @ts-expect-error: a date is plain text, never a Date.
  DateInput(h, { ...options, value: new Date(0) });
  // @ts-expect-error: the caller does not own the popup.
  DateInput(h, { ...options, open: true });
  // @ts-expect-error: there are no ranges or several months.
  DateInput(h, { ...options, months: 2 });
  // @ts-expect-error: disabling is the Field's job.
  DateInput(h, { ...options, disabled: true });
};

/* oxlint-enable fridgedoor/no-library-restyle */

describe("DateInput", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named and described by the Field and marked invalid by its error", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(DateInputExample, {
        ...dateInputExamples.hint.props,
        error: "Too early",
      });

      scene
        .expectMount(TrackPickerRoot({}))
        .expect(box("Party date"))
        .toHaveValue("12/22/2026")
        .expect(box("Party date"))
        .toHaveAttribute("aria-invalid", "true")
        .expect(box("Party date"))
        .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/)
        .expect(opener("Party date"))
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": "false" });
    }),
  );

  it.effect("writes the date in the locale's order", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(DateInputExample, dateInputExamples.british.props);

      scene.expectMount(TrackPickerRoot({})).expect(box("Party date")).toHaveValue("22/12/2026");
    }),
  );

  it.effect("shows an empty box for text that names no day", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(DateInputExample, dateInputExamples.unreadable.props);

      scene.expectMount(TrackPickerRoot({})).expect(box("Imported date")).toHaveValue("");
    }),
  );

  it.effect("is disabled with its button while the Field is", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(DateInputExample, dateInputExamples.disabled.props);

      scene
        .expectMount(TrackPickerRoot({}))
        .expect(box("Party date"))
        .toBeDisabled()
        .expect(opener("Party date"))
        .toBeDisabled();
    }),
  );
});
