import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Input, inputKinds } from "../../../src/components/ui/input.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  UpdatedCook: { value: Schema.String },
  ToggledSaving: {},
});

export const inputExampleProps = Schema.Struct({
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
  props: inputExampleProps,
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
      hint:
        save === true
          ? model.saving
            ? "Saving… Press Enter to finish."
            : "Press Enter to simulate saving."
          : hint,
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
      return h.form
        .attr("aria-label", "Simulate saving a meal")
        .on("submit", Message.ToggledSaving())
        .children(first);
    }

    if (pair !== true) {
      return h.div.class(narrow === true ? "fd-showcase-narrow items-stretch" : "").children(first);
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
      .class("fd-showcase-narrow items-stretch")
      .children(h.div.class("grid min-w-0 grid-cols-2 gap-3").children(first, second));
  },
});

const dinner = { label: "Dinner name", placeholder: "Sheet-pan chicken" } as const;

const filled = { ...dinner, value: "Sheet-pan chicken" } as const;

export const inputExamples = {
  empty: { props: dinner },
  formOnly: { props: { label: "Pairing code", formOnly: true, hint: "Enter a sample code." } },
  filled: { props: filled },
  hint: { props: { ...filled, hint: "Shown on the wall" } },
  error: { props: { label: "Recipe title", error: "Give the recipe a title" } },
  disabled: { props: { ...dinner, disabled: true } },
  disabledFilled: { props: { ...filled, disabled: true, hint: "Disabled" } },
  required: { props: { label: "Household name", required: true } },
  maxLength: {
    props: {
      label: "Shopping list",
      value: "School lunches",
      maxLength: 24,
      hint: "Up to 24 characters",
    },
  },
  optional: { props: { label: "Cook", placeholder: "Jules", optional: true } },
  labelHidden: { props: { ...dinner, labelHidden: true } },
  search: { props: { label: "Search recipes", kind: "search", placeholder: "Tacos" } },
  searchFilled: {
    props: {
      label: "Search recipes",
      kind: "search",
      value: "Tacos",
      placeholder: "Name or ingredient",
    },
  },
  email: { props: { label: "Email", kind: "email", placeholder: "sam@example.com" } },
  url: {
    props: { label: "Recipe link", kind: "url", placeholder: "https://example.com/tacos" },
  },
  password: { props: { label: "Household password", kind: "password", value: "correct horse" } },
  readOnly: {
    props: {
      label: "Recipe link",
      value: "https://example.com/tacos",
      readOnly: true,
      hint: "Read only",
    },
  },
  saving: {
    props: {
      label: "Dinner name",
      value: "Sheet-pan chicken",
      save: true,
      enterKey: "done",
    },
  },
  numeric: { props: { label: "Portions", kind: "numeric", placeholder: "4" } },
  decimal: { props: { label: "Weekly amount", kind: "decimal", placeholder: "12.50" } },
  negative: { props: { label: "Balance change", kind: "decimal", value: "-12.50" } },
  keyboardDone: { props: { ...filled, enterKey: "done" } },
  keyboardNext: { props: { label: "First name", value: "Kit", enterKey: "next" } },
  keyboardSearch: {
    props: { label: "Search recipes", kind: "search", placeholder: "Tacos", enterKey: "search" },
  },
  keyboardSend: {
    props: { label: "Quick reply", value: "Dinner is ready", enterKey: "send" },
  },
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

export const InputCases = Case.make(InputExample, inputExamples);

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
        .class("min-w-0")
        .children(InputExample(h, { key, props: inputExamples[key].props }));

    const section = (title: string, ...keys: ReadonlyArray<keyof typeof inputExamples>) =>
      h.section
        .class("grid min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 3, size: "subtitle", children: [title] }),
          h.div
            .class(
              "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] items-start gap-4",
            )
            .children(...keys.map(show)),
        );

    return h.div
      .class("mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6")
      .children(
        section(
          "Everyday fields",
          "required",
          "filled",
          "optional",
          "maxLength",
          "formOnly",
          "error",
        ),
        section("Input kinds", "searchFilled", "email", "url", "password", "numeric", "decimal"),
        section("Availability", "disabledFilled", "readOnly", "saving"),
      );
  },
});

export const showcase: Showcase = { group: "Forms", name: "Input", component: InputShowcase };
