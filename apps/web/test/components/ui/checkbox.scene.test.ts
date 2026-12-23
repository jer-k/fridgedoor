/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Checkbox, CheckboxGroup } from "../../../src/components/ui/checkbox.ts";
import type { FieldControl, FieldGroupControl } from "../../../src/components/ui/field.ts";
import { checkboxExamples, CheckboxExample } from "./checkbox.cases.ts";

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const closedApi = <M>(h: Html.H<M>, message: M, field: FieldControl, group: FieldGroupControl) => {
  const base = { checked: false, onToggle: () => message };

  // @ts-expect-error: a box needs a name, from `field` or `label`.
  Checkbox(h, base);
  // @ts-expect-error: not both.
  Checkbox(h, { ...base, field, label: "Done" });
  // @ts-expect-error: the field disables the box.
  Checkbox(h, { ...base, field, disabled: true });
  // @ts-expect-error: the field sets the id its label points at.
  Checkbox(h, { ...base, field, id: "mine" });
  // @ts-expect-error: there is no class option.
  Checkbox(h, { ...base, label: "Done", class: "wide" });
  // @ts-expect-error: there is no className option.
  Checkbox(h, { ...base, label: "Done", className: "wide" });
  // @ts-expect-error: there is no style option.
  Checkbox(h, { ...base, label: "Done", style: {} });
  // @ts-expect-error: there is no mixed state.
  Checkbox(h, { ...base, label: "Done", indeterminate: true });
  // @ts-expect-error: there is no size option.
  Checkbox(h, { ...base, label: "Done", size: "large" });
  // @ts-expect-error: a finished node takes no classes.
  Checkbox(h, { ...base, label: "Done" }).class("wide");

  const set = { field: group, value: [], options: [], onChange: () => message };

  // @ts-expect-error: there is no class option.
  CheckboxGroup(h, { ...set, class: "wide" });
  // @ts-expect-error: there is no style option.
  CheckboxGroup(h, { ...set, style: {} });
  // @ts-expect-error: a finished node takes no styles.
  CheckboxGroup(h, set).style({});
};

const example = (name: keyof typeof checkboxExamples) =>
  HtmlScene.make(CheckboxExample, checkboxExamples[name].props);

describe("Checkbox", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is an unticked checkbox named by its field", () =>
    Effect.gen(function* () {
      const scene = yield* example("setting");

      scene
        .expect(box("Remind me the night before"))
        .toHaveAttributes({ "aria-checked": "false", type: "button", disabled: false });
    }),
  );

  it.effect("is named by its label on its own, and natively disabled", () =>
    Effect.gen(function* () {
      const scene = yield* example("aloneDisabled");

      scene
        .expect(box("Done: Buy eggs"))
        .toBeDisabled()
        .expect(box("Done: Buy eggs"))
        .toHaveAttribute("aria-checked", "false");
    }),
  );

  it.effect("names a set and each of its choices", () =>
    Effect.gen(function* () {
      const scene = yield* example("oneDisabled");

      scene
        .expect(HtmlLocator.role("group", { name: "Repeat on" }))
        .toExist()
        .expect(box("Mon"))
        .toHaveAttribute("aria-checked", "true")
        .expect(box("Wed"))
        .toBeDisabled()
        .expect(box("Thu"))
        .toHaveAttributes({ "aria-checked": "false", disabled: false });
    }),
  );

  it.effect("disables every choice with its field", () =>
    Effect.gen(function* () {
      const scene = yield* example("weekdaysDisabled");

      scene.expect(box("Mon")).toBeDisabled().expect(box("Sun")).toBeDisabled();
    }),
  );
});
