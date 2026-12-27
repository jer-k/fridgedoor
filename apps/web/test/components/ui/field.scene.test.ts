import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { InputElement } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { TrackSelectInput } from "../../../src/components/ui/select.ts";
import { fieldExamples, FieldExample } from "./field.cases.ts";

const role = HtmlLocator.role;

const arrangements = [
  { example: fieldExamples.input, name: "Dinner name", target: "textbox" },
  { example: fieldExamples.textarea, name: "Cooking notes", target: "textbox" },
  { example: fieldExamples.checkboxes, name: "Cooking days", target: "checkbox" },
  { example: fieldExamples.radios, name: "Who cooks", target: "radio" },
  { example: fieldExamples.select, name: "Repeat", target: "combobox" },
  { example: fieldExamples.switch, name: "Remind me", target: "switch" },
  { example: fieldExamples.checkbox, name: "Pack school bag", target: "checkbox" },
] as const;

const described = { hint: "Shown on the wall", error: "Pick something" };

const members = new Map([
  ["checkboxes", "Monday"],
  ["radios", "Kit"],
]);

/* oxlint-disable fridgedoor/no-library-restyle -- this proves restyling is rejected */
const closedApi = <M>(h: Html.H<M>) => {
  const control = () => h.input;

  // @ts-expect-error: there is no class option.
  Field(h, { key: "a", label: "Name", control, class: "wide" });
  // @ts-expect-error: there is no className option.
  Field(h, { key: "a", label: "Name", control, className: "wide" });
  // @ts-expect-error: there is no style option.
  Field(h, { key: "a", label: "Name", control, style: {} });
  // @ts-expect-error: the key is required.
  Field(h, { label: "Name", control });
  // @ts-expect-error: a finished element takes no classes.
  Field(h, { key: "a", label: "Name", control }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Field(h, { key: "a", label: "Name", control }).style({});
  // @ts-expect-error: the part fits only a form control.
  Field(h, { key: "a", label: "Name", control: (field) => field.part(h.div) });
  // @ts-expect-error: only a group has a group part.
  Field(h, { key: "a", label: "Name", control: (field) => field.group(h.div) });
  // @ts-expect-error: only a popup draws its own label.
  Field(h, { key: "a", label: "Name", kind: "group", control: (field) => field.labelled });
};

/* oxlint-enable fridgedoor/no-library-restyle */

/** The `part` signature a library control takes, as `Button` does. */
const partFits = <M>(h: Html.H<M>) =>
  Field(h, {
    key: "a",
    label: "Name",
    control: (field) => {
      const input: (element: InputElement<M>) => InputElement<M> = field.part;

      return [
        input(h.input),
        field.part(h.textarea),
        field.part(h.select),
        Button(h, { label: "Choose", part: field.part }),
      ];
    },
  });

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const requirements = <M>(h: Html.H<M>, hinted: View.Element<M, Hints>) => {
  const field = Field(h, { key: "a", label: "Name", control: () => hinted });
  const required: View.Node<M, Hints> = field;
  // @ts-expect-error: the control's service requirement is kept.
  const free: View.Node<M> = field;

  return [required, free];
};

const Plain = Html.component({
  name: "Plain",
  props: Schema.Struct({ error: Schema.optional(Schema.String) }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    Field(h, {
      key: "date",
      label: "Date",
      kind: "popup",
      error: h.props.error,
      control: (field) =>
        field.labelled(undefined, () => [field.part(h.input).attr("aria-label", field.label)]),
    }),
});

describe("Field", () => {
  it("keeps its API closed to callers", () => {
    expect([closedApi, partFits, requirements]).toHaveLength(3);
  });

  for (const { example, name, target } of arrangements) {
    const { fixture } = example.props;
    const member = members.get(fixture);
    const focused = member === undefined ? role(target, { name }) : role(target, { name: member });

    it.effect(`names, describes and invalidates the ${fixture}`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FieldExample, { ...example.props, ...described });

        if (fixture === "select") scene.expectMount(TrackSelectInput({}));

        if (member !== undefined) {
          scene.expect(role(fixture === "radios" ? "radiogroup" : "group", { name })).toExist();
        }

        scene
          .expect(focused)
          .toHaveAttribute("aria-describedby", /^\S*description\S* \S*error\S*$/)
          .expect(role("alert"))
          .toHaveText("Pick something")
          .expect(Locator.tag("p"))
          .toHaveCount(2);

        scene
          .expect(fixture === "radios" ? role("radiogroup") : focused)
          .toHaveAttribute("aria-invalid", "true");
      }),
    );

    it.effect(`marks the ${fixture} without a missing error reference`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FieldExample, { ...example.props, invalid: true });

        if (fixture === "select") scene.expectMount(TrackSelectInput({}));

        scene
          .expect(fixture === "radios" ? role("radiogroup") : focused)
          .toHaveAttribute("aria-invalid", "true")
          .expect(focused)
          .toHaveAttribute("aria-describedby", false)
          .expect(role("alert"))
          .toBeAbsent();
      }),
    );

    it.effect(`has no error or invalid state on a plain ${fixture}`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FieldExample, example.props);

        if (fixture === "select") scene.expectMount(TrackSelectInput({}));

        scene
          .expect(focused)
          .toHaveAttributes({ "aria-invalid": false, "aria-describedby": false })
          .expect(focused)
          .toBeDisabled(false)
          .expect(role("alert"))
          .toBeAbsent();
      }),
    );

    it.effect(`disables the ${fixture} and hides its error`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FieldExample, {
          ...example.props,
          ...described,
          disabled: true,
        });

        if (fixture === "select") scene.expectMount(TrackSelectInput({}));

        scene
          .expect(focused)
          .toBeDisabled()
          .expect(focused)
          .toHaveAttribute("aria-invalid", false)
          .expect(role("alert"))
          .toBeAbsent();
      }),
    );
  }

  it.effect("shares one description without replacing individual labels", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(FieldExample, fieldExamples.shared.props);
      scene
        .expect(role("group", { name: "Names" }))
        .toExist()
        .expect(Locator.tag("p"))
        .toHaveCount(1)
        .expect(Locator.tag("p"))
        .toHaveText("Shown on the wall");

      for (const name of ["First name", "Second name"]) {
        scene
          .expect(role("textbox", { name }))
          .toHaveAttribute("aria-describedby", /^\S*description\S*$/);
      }
    }),
  );

  it.effect("keeps shared hints and hides invalid state while the group is disabled", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(FieldExample, {
        ...fieldExamples.shared.props,
        invalid: true,
        disabled: true,
      });

      for (const name of ["First name", "Second name"]) {
        scene
          .expect(role("textbox", { name }))
          .toBeDisabled()
          .expect(role("textbox", { name }))
          .toHaveAttribute("aria-invalid", false)
          .expect(role("textbox", { name }))
          .toHaveAttribute("aria-describedby", /^\S*description\S*$/);
      }
    }),
  );

  it.effect("puts Optional in the label and keeps a hidden label named", () =>
    Effect.gen(function* () {
      const optional = yield* HtmlScene.make(FieldExample, fieldExamples.optional.props);

      optional.expect(role("textbox", { name: "Dinner name Optional" })).toExist();

      const hidden = yield* HtmlScene.make(FieldExample, fieldExamples.labelHidden.props);

      hidden
        .expect(role("textbox", { name: "Dinner name" }))
        .toExist()
        .expect(Locator.tag("label"))
        .toHaveAttribute("class", /sr-only/);
    }),
  );

  it.effect("leaves block padding to visible row labels only", () =>
    Effect.gen(function* () {
      const input = yield* HtmlScene.make(FieldExample, fieldExamples.input.props);
      input.expect(Locator.tag("label")).toHaveAttribute("class", /\bp-0\b/);

      for (const example of [fieldExamples.switch, fieldExamples.rows, fieldExamples.longRow]) {
        const row = yield* HtmlScene.make(FieldExample, { ...example.props, stacked: false });
        row
          .expect(Locator.attr("class", /fd-field-row-label/))
          .toHaveAttribute("class", /^(?!.*\bp-0\b)/);

        const hidden = yield* HtmlScene.make(FieldExample, {
          ...example.props,
          stacked: false,
          labelHidden: true,
        });

        hidden
          .expect(Locator.attr("class", /sr-only/))
          .toHaveAttribute("class", /\bp-0\b/)
          .expect(Locator.attr("class", /fd-field-row-label/))
          .toBeAbsent();
      }
    }),
  );

  it.effect("points a row's text and control labels at the control", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(FieldExample, fieldExamples.switch.props);

      scene
        .expect(Locator.tag("label"))
        .toHaveCount(2)
        .expect(Locator.attr("for", /control/))
        .toHaveCount(2);
    }),
  );

  it.effect("keeps the same alert while typing", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(FieldExample, fieldExamples.hintAndError.props);

      scene
        .type(role("textbox"), "Tacos")
        .expect(role("textbox"))
        .toHaveValue("Tacos")
        .expect(role("alert"))
        .toHaveCount(1);
    }),
  );

  it.effect("names a popup part that has no label part from the label text", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Plain, { error: "Pick a day" });

      scene.expect(role("textbox", { name: "Date" })).toHaveAttribute("aria-describedby", /error/);
    }),
  );
});
