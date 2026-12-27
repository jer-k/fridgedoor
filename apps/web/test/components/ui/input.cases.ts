import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Input, inputKinds } from "../../../src/components/ui/input.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./input.cases.css";

const Message = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  UpdatedCook: { value: Schema.String },
  ToggledSaving: {},
});

const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.optional(Schema.String),
  kind: Schema.optional(Schema.Literals(inputKinds)),
  placeholder: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  labelHidden: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  formOnly: Schema.optional(Schema.Boolean),
  save: Schema.optional(Schema.Boolean),
  maxLength: Schema.optional(Schema.Int),
  enterKey: Schema.optional(Schema.Literals(["done", "next", "search", "send"])),
  narrow: Schema.optional(Schema.Boolean),
  pair: Schema.optional(Schema.Boolean),
});

export const InputExample = Html.component({
  name: "InputExample",
  props: exampleProps,
  model: Schema.Struct({
    typed: Schema.NullOr(Schema.String),
    cook: Schema.String,
    saving: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ typed: null, cook: "", saving: false }),
  update: {
    UpdatedValue: ($, { value }) => $.evolve({ typed: value }),
    UpdatedCook: ($, { value }) => $.evolve({ cook: value }),
    ToggledSaving: ($) => $.evolve({ saving: !$.model.saving }),
  },
  view: (h, model) => {
    const { label, hint, error, optional, disabled, labelHidden, narrow, pair, save } = h.props;

    const first = Field(h, {
      key: "first",
      label,
      hint,
      error,
      optional,
      disabled,
      labelHidden,
      control: (field) =>
        Input(h, {
          field,
          ...(h.props.formOnly === true
            ? { formOnly: { name: "code", resetKey: "example" } }
            : {
                value: model.typed ?? h.props.value ?? "",
                onInput: (value: string) => Message.UpdatedValue({ value }),
                kind: h.props.kind,
              }),
          placeholder: h.props.placeholder,
          required: h.props.required,
          maxLength: h.props.maxLength,
          enterKey: h.props.enterKey,
          readOnly: h.props.readOnly === true || model.saving,
        }),
    });

    if (save === true) {
      return h.form.on("submit", Message.ToggledSaving()).children(first);
    }

    if (pair !== true) {
      return h.div
        .class(narrow === true ? "fd-showcase-narrow fd-input-cases__narrow" : "")
        .children(first);
    }

    const second = Field(h, {
      key: "second",
      label: "Cook",
      control: (field) =>
        Input(h, {
          field,
          value: model.cook,
          onInput: (value) => Message.UpdatedCook({ value }),
          placeholder: "Kit",
        }),
    });

    return h.div
      .class("fd-showcase-narrow fd-input-cases__narrow")
      .children(h.div.class("fd-input-cases__pair").children(first, second));
  },
});

const dinner = { label: "Dinner name", placeholder: "Sheet-pan chicken" } as const;

const filled = { ...dinner, value: "Sheet-pan chicken" } as const;

/** Input props for the workbench, the story and tests. */
export const inputExamples = {
  empty: { props: dinner },
  formOnly: { props: { label: "Pairing code", formOnly: true, hint: "Enter a sample code." } },
  filled: { props: filled },
  hint: { props: { ...filled, hint: "Shown on the wall" } },
  error: { props: { ...dinner, error: "Give the dinner a name" } },
  disabled: { props: { ...dinner, disabled: true } },
  disabledFilled: { props: { ...filled, disabled: true } },
  optional: { props: { ...dinner, optional: true } },
  labelHidden: { props: { ...dinner, labelHidden: true } },
  search: { props: { label: "Search recipes", kind: "search", placeholder: "Tacos" } },
  email: { props: { label: "Email", kind: "email", placeholder: "sam@example.com" } },
  url: {
    props: { label: "Recipe link", kind: "url", placeholder: "https://example.com/tacos" },
  },
  password: { props: { label: "Household password", kind: "password", value: "correct horse" } },
  readOnly: {
    props: { label: "Recipe link", value: "https://example.com/tacos", readOnly: true },
  },
  saving: { props: { ...filled, save: true, enterKey: "done" } },
  numeric: { props: { label: "Portions", kind: "numeric", placeholder: "4" } },
  decimal: { props: { label: "Weekly amount", kind: "decimal", placeholder: "12.50" } },
  negative: { props: { label: "Balance change", kind: "decimal", value: "-12.50" } },
  long: {
    props: {
      label: "Dinner name",
      value: "Slow-cooked chicken and vegetable casserole with extra dumplings for Sunday",
      narrow: true,
    },
  },
  unbroken: {
    props: {
      label: "Supercalifragilisticexpialidocioushouseholdcasserole",
      value: "Supercalifragilisticexpialidocioushouseholdcasseroleisnotallowed",
      error: "Supercalifragilisticexpialidocioushouseholdcasseroleisnotallowed",
      narrow: true,
    },
  },
  rightToLeft: { props: { label: "Dinner name", value: "دجاج مشوي مع الخضار" } },
  pair: { props: { ...filled, pair: true } },
} as const;

/** Input states as cases. */
export const InputCases = Case.make(InputExample, inputExamples);

/** Every kind and state of Input, for the library overview. */
export const InputShowcase = Html.component({
  name: "InputShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof inputExamples) =>
      h.div
        .key(key)
        .class("fd-input-cases__cell")
        .children(InputExample(h, { key, props: inputExamples[key].props }));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Empty and filled", show("empty"), show("filled"), show("hint")),
      ShowcaseRow(
        h,
        "States",
        show("error"),
        show("disabled"),
        show("disabledFilled"),
        show("optional"),
        show("labelHidden"),
        show("readOnly"),
      ),
      ShowcaseRow(h, "Kinds", show("search"), show("email"), show("url"), show("password")),
      ShowcaseRow(h, "Read on submit", show("formOnly")),
      ShowcaseRow(h, "Amounts", show("numeric"), show("decimal"), show("negative")),
      ShowcaseRow(
        h,
        "Long, right to left and side by side",
        show("long"),
        show("unbroken"),
        show("rightToLeft"),
        show("pair"),
      ),
      ShowcaseRow(
        h,
        "In a card",
        h.div.class("fd-input-cases__cell").children(
          Card(h, {
            title: "Add a recipe",
            headingLevel: 3,
            children: [InputExample(h, { key: "card", props: inputExamples.filled.props })],
          }),
        ),
      ),
    );
  },
});

/** Input's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Input", component: InputShowcase };
