import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Checkbox, CheckboxGroup, Input, RadioGroup, Select, Switch } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Field, type FieldControl, type FieldText } from "../../../src/components/ui/field.ts";
import { Icon } from "../../../src/components/ui/icon.ts";
import { chevronDown } from "../../../src/components/ui/icons/chevron-down.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./field.cases.css";

const Message = UiSchema.TaggedEnum({
  UpdatedName: { value: Schema.String },
  UpdatedNotes: { value: Schema.String },
  UpdatedDays: { value: Schema.Array(Schema.String) },
  PickedCook: { value: Schema.String },
  PickedRepeat: { value: Schema.String },
  OpenedRepeat: {},
  ClosedRepeat: {},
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
  open: Schema.Boolean,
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
  open: false,
  remind: true,
  packed: false,
  toggles: 0,
});

const fixtures = [
  "input",
  "textarea",
  "checkboxes",
  "radios",
  "select",
  "switch",
  "checkbox",
] as const;

type Fixture = (typeof fixtures)[number];

type Text = Omit<FieldText, "key"> & { readonly key?: string };

const days = ["Monday", "Wednesday", "Friday"];

const cooks = ["Kit", "Sam"];

const repeats = ["Never", "Every week", "Every other week"].map((value) => ({
  value,
  label: value,
}));

const textInput = (h: Html.H<Message>, value: string, field: FieldControl) =>
  Input(h, {
    element: field.part(h.input.class("fd-field-fixture__input")),
    props: { value },
    onUpdate: ({ value }) => Message.UpdatedName({ value }),
  });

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
      control: (field) => textInput(h, values.name, field),
    });
  }

  if (fixture === "textarea") {
    return Field(h, {
      ...text,
      key,
      control: (field) =>
        field
          .part(h.textarea.class("fd-field-fixture__input"))
          .attr("rows", "3")
          .value(values.notes)
          .on("input", ({ value }) => Message.UpdatedNotes({ value })),
    });
  }

  if (fixture === "checkboxes") {
    return Field(h, {
      ...text,
      key,
      kind: "group",
      control: (field) =>
        CheckboxGroup(h, {
          props: { value: values.days, disabled: field.disabled },
          onEmit: { Updated: ({ value }) => Message.UpdatedDays({ value }) },
          view: (group) =>
            group.root(field.group(h.div.class("fd-field-fixture__choices"))).children(
              days.map((day) =>
                h.label
                  .key(day)
                  .class("fd-field-fixture__choice")
                  .children(
                    Checkbox(h, {
                      key: day,
                      props: { value: day, disabled: field.disabled },
                      view: (checkbox) =>
                        checkbox
                          .root(field.part(h.button.class("fd-field-fixture__box")))
                          .children(checkbox.indicator(h.span.class("fd-field-fixture__mark"))),
                    }),
                    day,
                  ),
              ),
            ),
        }),
    });
  }

  if (fixture === "radios") {
    return Field(h, {
      ...text,
      key,
      kind: "group",
      control: (field) =>
        RadioGroup(h, {
          props: {
            value: values.cook,
            items: cooks.map((value) => ({ value })),
            disabled: field.disabled,
            invalid: field.invalid,
          },
          onEmit: { Picked: ({ value }) => Message.PickedCook({ value }) },
          view: (group) =>
            group.root(field.group(h.div.class("fd-field-fixture__choices"))).children(
              cooks.map((cook) =>
                h.label
                  .key(cook)
                  .class("fd-field-fixture__choice")
                  .children(
                    group
                      .radio({
                        element: field.part(
                          h.button.class("fd-field-fixture__box fd-field-fixture__box--round"),
                        ),
                        value: cook,
                      })
                      .children(
                        group.indicator({
                          element: h.span.class("fd-field-fixture__mark"),
                          value: cook,
                        }),
                      ),
                    cook,
                  ),
              ),
            ),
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
          props: { checked: values.remind, disabled: field.disabled },
          onToggle: ({ checked }) => Message.ToggledRemind({ checked }),
          view: (parts) =>
            parts
              .root(field.part(h.button.class("fd-field-fixture__switch")))
              .children(parts.thumb(h.span.class("fd-field-fixture__thumb"))),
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
          props: { checked: values.packed, disabled: field.disabled },
          onEmit: { Toggled: ({ checked }) => Message.ToggledPacked({ checked }) },
          view: (checkbox) =>
            checkbox
              .root(field.part(h.button.class("fd-field-fixture__box")))
              .children(checkbox.indicator(h.span.class("fd-field-fixture__mark"))),
        }),
    });
  }

  return Field(h, {
    ...text,
    key,
    kind: "popup",
    control: (field) =>
      Select(h, {
        props: {
          open: values.open,
          value: values.repeat,
          items: repeats,
          disabled: field.disabled,
          alignItemWithTrigger: false,
        },
        onEmit: {
          RequestedOpen: () => Message.OpenedRepeat(),
          RequestedClose: () => Message.ClosedRepeat(),
          Picked: ({ value }) => Message.PickedRepeat({ value: String(value) }),
          Settled: () => undefined,
        },
        view: (select) =>
          field.labelled(select.label, () => [
            select
              .trigger(field.part(h.button.class("fd-field-fixture__input")))
              .children(
                select.value(h.span),
                select
                  .icon(h.span.class("fd-field-fixture__arrow"))
                  .children(Icon(h, { icon: chevronDown })),
              ),
            select
              .positioner(h.div.class("fd-field-fixture__positioner"))
              .children(
                select
                  .popup(h.div.class("fd-field-fixture__popup"))
                  .children(
                    repeats.map(({ value, label }) =>
                      select
                        .item({ element: h.div.class("fd-field-fixture__item"), value })
                        .children(select.itemText(h.div).children(label)),
                    ),
                  ),
              ),
          ]),
      }),
  });
};

const exampleProps = Schema.Struct({
  fixture: Schema.Literals(fixtures),
  label: Schema.String,
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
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
  init,
  update: {
    UpdatedName: ($, { value }) => $.evolve({ name: value }),
    UpdatedNotes: ($, { value }) => $.evolve({ notes: value }),
    UpdatedDays: ($, { value }) => $.evolve({ days: value }),
    PickedCook: ($, { value }) => $.evolve({ cook: value }),
    PickedRepeat: ($, { value }) => $.evolve({ repeat: value }),
    OpenedRepeat: ($) => $.evolve({ open: true }),
    ClosedRepeat: ($) => $.evolve({ open: false }),
    ToggledRemind: ($, { checked }) => $.evolve({ remind: checked, toggles: $.model.toggles + 1 }),
    ToggledPacked: ($, { checked }) => $.evolve({ packed: checked, toggles: $.model.toggles + 1 }),
  },
  view: (h, values) => {
    const { fixture, label, hint, error, optional, disabled, labelHidden } = h.props;
    const text = { label, hint, error, optional, disabled, labelHidden };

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
      ),
      ShowcaseRow(
        h,
        "With an error",
        show("error", fieldExamples.error.props),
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
