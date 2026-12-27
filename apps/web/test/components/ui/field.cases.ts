import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Checkbox, CheckboxGroup } from "../../../src/components/ui/checkbox.ts";
import { Field, type FieldText } from "../../../src/components/ui/field.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { RadioCards } from "../../../src/components/ui/radio-cards.ts";
import { Select } from "../../../src/components/ui/select.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import { Textarea } from "../../../src/components/ui/textarea.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./field.cases.css";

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
        group.group(h.div.class("fd-field-fixture__pair")).children(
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

const exampleProps = Schema.Struct({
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
});

export const FieldExample = Html.component({
  name: "FieldExample",
  props: exampleProps,
  model,
  message: Message,
}).make({
  init: ({ props }) =>
    props.fixture === "shared" ? { ...init(), name: "Kit", notes: "Sam" } : init(),
  update: {
    UpdatedName: ($, { value }) => $.evolve({ name: value }),
    UpdatedNotes: ($, { value }) => $.evolve({ notes: value }),
    UpdatedDays: ($, { value }) => $.evolve({ days: value }),
    PickedCook: ($, { value }) => $.evolve({ cook: value }),
    PickedRepeat: ($, { value }) => $.evolve({ repeat: value }),
    ToggledRemind: ($, { checked }) => $.evolve({ remind: checked, toggles: $.model.toggles + 1 }),
    ToggledPacked: ($, { checked }) => $.evolve({ packed: checked, toggles: $.model.toggles + 1 }),
  },
  view: (h, values) => {
    const { fixture, label, hint, error, invalid, optional, disabled, labelHidden } = h.props;
    const text = { label, hint, error, invalid, optional, disabled, labelHidden };

    return h.div
      .class("fd-showcase fd-field-fixture")
      .attr("data-toggles", `${values.toggles}`)
      .children(
        h.props.pair === true
          ? h.div
              .class("fd-field-fixture__pair")
              .children(
                draw(h, values, fixture, { ...text, key: "first" }),
                draw(h, values, fixture, { label: "Second name", key: "second" }),
              )
          : h.div
              .class(h.props.narrow === true ? "fd-showcase-narrow fd-field-fixture__narrow" : "")
              .children(
                draw(h, values, fixture, text),
                h.props.stacked === true &&
                  draw(h, values, fixture, { label: "Set the table", key: "second" }),
              ),
      );
  },
});

const name = { fixture: "input", label: "Dinner name" } as const;

const longError =
  "A dinner called this is already planned for Wednesday, so pick another name or move that one first.";

/** Field props for the workbench, the story and tests. */
export const fieldExamples = {
  input: { props: name },
  textarea: { props: { fixture: "textarea", label: "Cooking notes" } },
  checkboxes: { props: { fixture: "checkboxes", label: "Cooking days" } },
  radios: { props: { fixture: "radios", label: "Who cooks" } },
  select: { props: { fixture: "select", label: "Repeat" } },
  hint: { props: { ...name, hint: "Shown on the wall" } },
  error: { props: { ...name, error: "Give the dinner a name" } },
  marked: { props: { ...name, hint: "Pick a shorter name", invalid: true } },
  shared: { props: { fixture: "shared", label: "Names", hint: "Shown on the wall" } },
  hintAndError: {
    props: { ...name, hint: "Shown on the wall", error: "Give the dinner a name" },
  },
  optional: { props: { ...name, optional: true } },
  disabled: { props: { ...name, hint: "Shown on the wall", disabled: true } },
  labelHidden: { props: { ...name, labelHidden: true } },
  long: {
    props: {
      ...name,
      label: "What should the wall call the slow-cooked chicken and vegetable casserole?",
      hint: "Supercalifragilisticexpialidocioushouseholdcasserolewithextradumplings",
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
  pair: { props: { ...name, error: "Give the dinner a name", pair: true } },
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
      hint: "Supercalifragilisticexpialidocioushouseholdreminderwithextrabells",
      error: longError,
      optional: true,
      narrow: true,
    },
  },
} as const;

/** Field states as cases. */
export const FieldCases = Case.make(FieldExample, fieldExamples);

/** Every arrangement and state of Field, for the library overview. */
export const FieldShowcase = Html.component({
  name: "FieldShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: string, props: typeof exampleProps.Type) =>
      h.div.key(key).class("fd-field-fixture__cell").children(FieldExample(h, { key, props }));

    const { input, textarea, checkboxes, radios, select } = fieldExamples;

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Around any control",
        show("input", { ...input.props, hint: "Shown on the wall" }),
        show("textarea", { ...textarea.props, optional: true }),
        show("checkboxes", checkboxes.props),
        show("radios", radios.props),
        show("select", select.props),
        show("shared", fieldExamples.shared.props),
      ),
      ShowcaseRow(
        h,
        "With an error",
        show("error", fieldExamples.error.props),
        show("marked", fieldExamples.marked.props),
        show("hint-error", fieldExamples.hintAndError.props),
        show("radios-error", { ...radios.props, error: "Pick who cooks" }),
        show("select-error", { ...select.props, error: "Pick how often it repeats" }),
      ),
      ShowcaseRow(
        h,
        "Disabled and hidden label",
        show("disabled", fieldExamples.disabled.props),
        show("disabled-days", { ...checkboxes.props, disabled: true }),
        show("disabled-select", { ...select.props, disabled: true }),
        show("hidden", fieldExamples.labelHidden.props),
      ),
      ShowcaseRow(
        h,
        "Label beside a switch or checkbox",
        show("switch", { ...fieldExamples.switch.props, hint: "A nudge on the wall" }),
        show("rows", fieldExamples.rows.props),
        show("checkbox-error", {
          ...fieldExamples.checkbox.props,
          error: "Pack it before you leave",
        }),
        show("switch-disabled", { ...fieldExamples.switch.props, disabled: true }),
        show("long-row", fieldExamples.longRow.props),
      ),
      ShowcaseRow(
        h,
        "Side by side, long and unbroken text",
        show("pair", fieldExamples.pair.props),
        show("long", fieldExamples.long.props),
        show("unbroken", fieldExamples.unbroken.props),
      ),
    );
  },
});

/** Field's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Field", component: FieldShowcase };
