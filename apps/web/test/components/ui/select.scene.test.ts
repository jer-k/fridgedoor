/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { Html } from "effect/ui/html";
import type { FieldControl, FieldPopupControl } from "../../../src/components/ui/field.ts";
import { Select, TrackSelectInput } from "../../../src/components/ui/select.ts";
import { selectExamples, SelectExample } from "./select.cases.ts";

const box = (name: string) => HtmlLocator.role("combobox", { name });

const closedApi = <M>(
  h: Html.H<M>,
  field: FieldPopupControl<M>,
  single: FieldControl,
  pick: (repeat: "daily" | "weekly") => M,
) => {
  const base = {
    field,
    onSelect: pick,
    options: [
      { value: "daily", label: "Daily" },
      { value: "weekly", label: "Every week" },
    ],
  } as const;

  Select(h, { ...base, value: "daily" });
  Select(h, { ...base, value: null, placeholder: "Choose how often", required: true });
  // @ts-expect-error: the value must be one of the options.
  Select(h, { ...base, value: "monthly" });
  Select(h, {
    ...base,
    value: null,
    // @ts-expect-error: onSelect takes the options' values.
    onSelect: (repeat: "monthly") => pick("daily") ?? repeat,
  });
  // @ts-expect-error: the field is required.
  Select(h, { value: null, options: base.options, onSelect: pick });
  // @ts-expect-error: the field must be a popup.
  Select(h, { ...base, value: null, field: single });
  // @ts-expect-error: the Field draws the label.
  Select(h, { ...base, value: null, label: "Repeat" });
  // @ts-expect-error: the Field disables the select.
  Select(h, { ...base, value: null, disabled: true });
  // @ts-expect-error: the select owns whether it is open.
  Select(h, { ...base, value: null, open: true });
  // @ts-expect-error: there is no multiple selection.
  Select(h, { ...base, value: null, multiple: true });
  // @ts-expect-error: there is no search.
  Select(h, { ...base, value: null, search: true });
  // @ts-expect-error: options have no icons.
  Select(h, { ...base, value: null, options: [{ value: "daily", label: "Daily", icon: 1 }] });
  // @ts-expect-error: there is no class option.
  Select(h, { ...base, value: null, class: "wide" });
  // @ts-expect-error: there is no className option.
  Select(h, { ...base, value: null, className: "wide" });
  // @ts-expect-error: there is no style option.
  Select(h, { ...base, value: null, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  Select(h, { ...base, value: null, size: "large" });
  // @ts-expect-error: a finished node takes no classes.
  Select(h, { ...base, value: null }).class("wide");
};

describe("Select", () => {
  it("keeps its API closed and its values typed", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a closed combobox named and described by the Field", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SelectExample, selectExamples.hint.props);

      scene
        .expectMount(TrackSelectInput({}))
        .expect(box("Repeat"))
        .toHaveAttributes({ "aria-expanded": "false", "aria-haspopup": "listbox" })
        .expect(box("Repeat"))
        .toHaveAttribute("aria-describedby", /\S/)
        .expect(box("Repeat"))
        .toHaveText("Every week")
        .expect(HtmlLocator.role("option"))
        .toBeAbsent();
    }),
  );

  it.effect("marks the box invalid and keeps the error with it", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SelectExample, selectExamples.invalid.props);

      scene
        .expectMount(TrackSelectInput({}))
        .expect(box("Repeat"))
        .toHaveAttribute("aria-invalid", "true")
        .expect(box("Repeat"))
        .toHaveText("Choose…")
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Choose how often it repeats");
    }),
  );

  it.effect("disables the box with its Field", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SelectExample, selectExamples.disabled.props);

      scene.expectMount(TrackSelectInput({})).expect(box("Repeat")).toBeDisabled();
    }),
  );

  it.effect("says when the picked option is no longer there", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SelectExample, selectExamples.gone.props);

      scene.expectMount(TrackSelectInput({})).expect(box("Goal")).toHaveText("No longer available");
    }),
  );
});
