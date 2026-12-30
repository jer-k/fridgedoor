import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Checkbox, CheckboxGroup } from "../../../src/components/ui/checkbox.ts";
import { Field, type FieldText } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { RadioCards } from "../../../src/components/ui/radio-cards.ts";
import { Select } from "../../../src/components/ui/select.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import { Textarea } from "../../../src/components/ui/textarea.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  UpdatedName: { value: Schema.String },
  UpdatedNotes: { value: Schema.String },
  UpdatedDays: { value: Schema.Array(Schema.String) },
  PickedCook: { value: Schema.String },
  PickedRepeat: { value: Schema.String },
  ToggledRemind: { checked: Schema.Boolean },
  ToggledPacked: { checked: Schema.Boolean },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  name: Schema.String,
  notes: Schema.String,
  days: Schema.Array(Schema.String),
  cook: Schema.NullOr(Schema.String),
  repeat: Schema.NullOr(Schema.String),
  remind: Schema.Boolean,
  packed: Schema.Boolean,
  toggles: Schema.Int,
});

type Model = typeof model.Type;

const init = (): Model => ({
  name: "Sheet-pan chicken",
  notes: "Thaw the chicken.",
  days: ["Monday"],
  cook: "Kit",
  repeat: "Every week",
  remind: true,
  packed: false,
  toggles: 0,
});

const fixtures = [
  "input",
  "textarea",
  "shared",
  "checkboxes",
  "radios",
  "select",
  "switch",
  "checkbox",
] as const;

type Fixture = (typeof fixtures)[number];

type Text = Omit<FieldText, "key"> & { readonly key?: string };

const days = ["Monday", "Wednesday", "Friday"].map((value) => ({ value, label: value }));

const cooks = ["Kit", "Sam"].map((value) => ({ value, label: value }));

const repeats = ["Never", "Every week", "Every other week"].map((value) => ({
  value,
  label: value,
}));

const draw = (
  h: Html.H<Message>,
  values: Model,
  fixture: Fixture,
  { key = fixture, ...text }: Text,
): View.Node<Message> => {
  if (fixture === "input") {
    return Field(h, {
      ...text,
      key,
      control: (field) =>
        Input(h, {
          field,
          value: values.name,
          onInput: (value) => Message.UpdatedName({ value }),
        }),
    });
  }

  if (fixture === "shared") {
    return Field(h, {
      ...text,
      key,
      kind: "group",
      control: (group) =>
        group.group(h.div.class("grid min-w-0 grid-cols-2 gap-3")).children(
          Field(h, {
            key: "first",
            label: "First name",
            memberOf: group,
            control: (field) =>
              Input(h, {
                field,
                value: values.name,
                onInput: (value) => Message.UpdatedName({ value }),
              }),
          }),
          Field(h, {
            key: "second",
            label: "Second name",
            memberOf: group,
            control: (field) =>
              Input(h, {
                field,
                value: values.notes,
                onInput: (value) => Message.UpdatedNotes({ value }),
              }),
          }),
        ),
    });
  }

  if (fixture === "textarea") {
    return Field(h, {
      ...text,
      key,
      control: (field) =>
        Textarea(h, {
          field,
          value: values.notes,
          onInput: (value) => Message.UpdatedNotes({ value }),
        }),
    });
  }

  if (fixture === "checkboxes") {
    return Field(h, {
      ...text,
      key,
      kind: "group",
      control: (field) =>
        CheckboxGroup(h, {
          field,
          layout: "inline",
          value: values.days,
          options: days,
          onChange: (value) => Message.UpdatedDays({ value }),
        }),
    });
  }

  if (fixture === "radios") {
    return Field(h, {
      ...text,
      key,
      kind: "group",
      control: (field) =>
        RadioCards(h, {
          field,
          value: values.cook,
          options: cooks,
          onSelect: (value) => Message.PickedCook({ value }),
        }),
    });
  }

  if (fixture === "switch") {
    return Field(h, {
      ...text,
      key,
      kind: "switch",
      control: (field) =>
        Switch(h, {
          field,
          checked: values.remind,
          onToggle: (checked) => Message.ToggledRemind({ checked }),
        }),
    });
  }

  if (fixture === "checkbox") {
    return Field(h, {
      ...text,
      key,
      kind: "checkbox",
      control: (field) =>
        Checkbox(h, {
          key: "box",
          field,
          checked: values.packed,
          onToggle: (checked) => Message.ToggledPacked({ checked }),
        }),
    });
  }

  return Field(h, {
    ...text,
    key,
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        value: values.repeat,
        options: repeats,
        onSelect: (value) => Message.PickedRepeat({ value }),
      }),
  });
};

export const fieldExampleProps = Schema.Struct({
  fixture: Schema.Literals(fixtures),
  label: Schema.String,
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  invalid: Schema.optional(Schema.Boolean),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  labelHidden: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  pair: Schema.optional(Schema.Boolean),
  stacked: Schema.optional(Schema.Boolean),
  embedded: Schema.optional(Schema.Boolean),
  initialName: Schema.optional(Schema.String),
  initialCook: Schema.optional(Schema.NullOr(Schema.String)),
  initialRepeat: Schema.optional(Schema.NullOr(Schema.String)),
});

export const FieldExample = Html.component({
  name: "FieldExample",
  props: fieldExampleProps,
  model,
  message: Message,
}).make({
  init: ({ props }) => {
    const initial = props.fixture === "shared" ? { ...init(), name: "Kit", notes: "Sam" } : init();

    return {
      ...initial,
      name: props.initialName ?? initial.name,
      cook: props.initialCook === undefined ? initial.cook : props.initialCook,
      repeat: props.initialRepeat === undefined ? initial.repeat : props.initialRepeat,
    };
  },
  update: {
    UpdatedName: ($, { value }) => $.evolve({ name: value }),
    UpdatedNotes: ($, { value }) => $.evolve({ notes: value }),
    UpdatedDays: ($, { value }) => $.evolve({ days: value }),
    PickedCook: ($, { value }) => $.evolve({ cook: value }),
    PickedRepeat: ($, { value }) => $.evolve({ repeat: value }),
    ToggledRemind: ($, { checked }) => $.evolve({ remind: checked, toggles: $.model.toggles + 1 }),
    ToggledPacked: ($, { checked }) => $.evolve({ packed: checked, toggles: $.model.toggles + 1 }),
  },
  view: (h, values): View.Content<Message> => {
    const { hint, error, invalid, optional, disabled, labelHidden, fixture, label } = h.props;

    const text = { label, hint, error, invalid, optional, disabled, labelHidden };

    return h.div
      .class(h.props.embedded === true ? "min-w-0" : "fd-showcase min-w-0 p-4")
      .attr("data-toggles", `${values.toggles}`)
      .children(
        h.props.pair === true
          ? h.div.class("grid min-w-0 grid-cols-2 gap-3").children(
              draw(h, values, fixture, { ...text, key: "first" }),
              FieldExample(h, {
                key: "second",
                props: { fixture, label: "Dessert", initialName: "Pie", embedded: true },
              }),
            )
          : h.div
              .class(
                h.props.narrow === true
                  ? "grid w-72 max-w-full min-w-0 grid-cols-1 gap-3"
                  : "min-w-0",
              )
              .children(
                draw(h, values, fixture, text),
                h.props.stacked === true &&
                  FieldExample(h, {
                    key: "second",
                    props: { fixture, label: "Set the table", embedded: true },
                  }),
              ),
      );
  },
});

const name = { fixture: "input", label: "Dinner name" } as const;

const missingName = { ...name, initialName: "", error: "Give the dinner a name" };

const longError =
  "A dinner called this is already planned for Wednesday, so pick another name or move that one first.";

export const fieldExamples = {
  input: { props: name },
  textarea: { props: { fixture: "textarea", label: "Cooking notes" } },
  checkboxes: { props: { fixture: "checkboxes", label: "Cooking days" } },
  radios: { props: { fixture: "radios", label: "Who cooks" } },
  select: { props: { fixture: "select", label: "Repeat" } },
  hint: { props: { ...name, hint: "Shown on the wall" } },
  error: { props: missingName },
  marked: {
    props: {
      ...name,
      initialName: "Sheet-pan chicken and vegetable casserole for Wednesday",
      hint: "Pick a shorter name",
      invalid: true,
    },
  },
  shared: { props: { fixture: "shared", label: "Names", hint: "Shown on the wall" } },
  hintAndError: {
    props: { ...missingName, hint: "Shown on the wall" },
  },
  optional: { props: { ...name, optional: true } },
  disabled: { props: { ...name, hint: "Shown on the wall", disabled: true } },
  labelHidden: { props: { ...name, labelHidden: true } },
  long: {
    props: {
      ...name,
      label: "What should the wall call the slow-cooked chicken and vegetable casserole?",
      hint: "Use a short name everyone in the household will recognize.",
      error: longError,
      optional: true,
      narrow: true,
    },
  },
  unbroken: {
    props: {
      fixture: "input",
      label: "Supercalifragilisticexpialidocioushouseholdcasserole",
      error: "Supercalifragilisticexpialidocioushouseholdcasseroleisnotallowed",
      narrow: true,
    },
  },
  pair: { props: { ...missingName, pair: true } },
  switch: { props: { fixture: "switch", label: "Remind me" } },
  checkbox: { props: { fixture: "checkbox", label: "Pack school bag" } },
  rows: {
    props: {
      fixture: "checkbox",
      label: "Pack school bag",
      hint: "Kit · Morning",
      stacked: true,
      narrow: true,
    },
  },
  longRow: {
    props: {
      fixture: "switch",
      label: "Remind everyone to take the recycling and the garden waste out tonight",
      hint: "A reminder appears on the wall after dinner.",
      error: "Choose a time before turning on this reminder.",
      optional: true,
      narrow: true,
    },
  },
} as const;

export const FieldCases = Case.make(FieldExample, fieldExamples);

const fieldGallery = <M>(h: Html.H<M>) => {
  const show = (key: string, title: string, props: typeof fieldExampleProps.Type) =>
    h.div
      .key(key)
      .class("grid min-w-0 grid-cols-1 gap-2")
      .children(
        Heading(h, { level: 3, children: [title] }),
        FieldExample(h, { key, props: { ...props, embedded: true } }),
      );

  const group = (title: string, ...examples: ReadonlyArray<View.Input<M, never>>) =>
    h.div
      .class("grid min-w-0 grid-cols-1 gap-3")
      .children(
        Heading(h, { level: 2, size: "subtitle", children: [title] }),
        h.div
          .class(
            "grid min-w-0 grid-cols-1 items-start gap-5 @2xl:grid-cols-2",
            examples.length === 6 && "@4xl:grid-cols-3",
          )
          .children(...examples),
      );

  const { input, textarea, checkboxes, radios, select } = fieldExamples;

  return h.div.class("@container mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6").children(
    group(
      "Controls",
      show("input", "Input", { ...input.props, hint: "Shown on the wall" }),
      show("textarea", "Textarea", { ...textarea.props, optional: true }),
      show("checkboxes", "Checkbox group", checkboxes.props),
      show("radios", "Radio cards", radios.props),
      show("select", "Select", select.props),
      show("shared", "Shared guidance", fieldExamples.shared.props),
    ),
    group(
      "Guidance and validation",
      show("hint", "Hint", fieldExamples.hint.props),
      show("marked", "Marked invalid", fieldExamples.marked.props),
      show("error", "Error", fieldExamples.error.props),
      show("hint-error", "Hint and error", fieldExamples.hintAndError.props),
      show("radios-error", "Radio cards error", {
        ...radios.props,
        error: "Pick who cooks",
        initialCook: null,
      }),
      show("select-error", "Select error", {
        ...select.props,
        error: "Pick how often it repeats",
        initialRepeat: null,
      }),
    ),
    group(
      "Availability and naming",
      show("optional", "Optional", fieldExamples.optional.props),
      show("disabled", "Disabled", fieldExamples.disabled.props),
      show("disabled-days", "Disabled checkbox group", {
        ...checkboxes.props,
        disabled: true,
      }),
      show("disabled-radios", "Disabled radio cards", { ...radios.props, disabled: true }),
      show("disabled-select", "Disabled select", { ...select.props, disabled: true }),
      show("hidden", "Dinner name", fieldExamples.labelHidden.props),
    ),
    group(
      "Rows",
      show("switch", "Switch", {
        ...fieldExamples.switch.props,
        hint: "A nudge on the wall",
      }),
      show("rows", "Stacked checkboxes", fieldExamples.rows.props),
      show("checkbox-error", "Checkbox error", {
        ...fieldExamples.checkbox.props,
        error: "Pack it before you leave",
      }),
      show("switch-disabled", "Disabled switch", {
        ...fieldExamples.switch.props,
        disabled: true,
      }),
    ),
    group(
      "Tight layouts",
      show("pair", "Side by side", fieldExamples.pair.props),
      show("long", "Long wrapping text", fieldExamples.long.props),
      show("unbroken", "Unbroken text", fieldExamples.unbroken.props),
      show("long-row", "Long row", fieldExamples.longRow.props),
    ),
  );
};

export const FieldShowcase = Html.component({
  name: "FieldShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: fieldGallery,
});

export const showcase: Showcase = { group: "Forms", name: "Field", component: FieldShowcase };
