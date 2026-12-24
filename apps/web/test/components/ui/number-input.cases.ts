import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { NumberInput } from "../../../src/components/ui/number-input.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./number-input.cases.css";

const Amount = Schema.NullOr(Schema.Finite);

const Message = UiSchema.TaggedEnum({
  ChangedAmount: { value: Amount },
  ChangedSeconds: { value: Amount },
  ChangedName: { value: Schema.String },
  Submitted: {},
});

const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.optional(Amount),
  min: Schema.optional(Schema.Int),
  max: Schema.optional(Schema.Int),
  step: Schema.optional(Schema.Int),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  pair: Schema.optional(Schema.Boolean),
  form: Schema.optional(Schema.Boolean),
  /** Disables the box once the form is sent, as a form does while it saves. */
  locksOnSave: Schema.optional(Schema.Boolean),
});

export const NumberInputExample = Html.component({
  name: "NumberInputExample",
  props: exampleProps,
  model: Schema.Struct({
    changed: Schema.Boolean,
    amount: Amount,
    seconds: Amount,
    name: Schema.String,
    sent: Schema.Array(Amount),
    saved: Schema.NullOr(Schema.String),
  }),
  message: Message,
}).make({
  init: () => ({
    changed: false,
    amount: null,
    seconds: null,
    name: "Pasta",
    sent: [],
    saved: null,
  }),
  update: {
    ChangedAmount: ($, { value }) =>
      $.evolve({ changed: true, amount: value, sent: (sent) => [...sent, value] }),
    ChangedSeconds: ($, { value }) => $.evolve({ seconds: value }),
    ChangedName: ($, { value }) => $.evolve({ name: value }),
    Submitted: ($) =>
      $.evolve({
        saved: String($.model.changed ? $.model.amount : ($.props.value ?? null)),
      }),
  },
  view: (h, model) => {
    const { label, hint, error, optional, disabled, narrow, pair, form, locksOnSave } = h.props;
    const amount = model.changed ? model.amount : (h.props.value ?? null);

    const first = Field(h, {
      key: "amount",
      label,
      hint,
      error,
      optional,
      disabled: disabled === true || (locksOnSave === true && model.saved !== null),
      control: (field) =>
        NumberInput(h, {
          field,
          value: amount,
          onChange: (value) => Message.ChangedAmount({ value }),
          min: h.props.min,
          max: h.props.max,
          step: h.props.step,
          required: h.props.required,
        }),
    });

    const width = narrow === true ? "fd-showcase-narrow fd-number-input-cases__narrow" : "";

    if (pair === true) {
      const second = Field(h, {
        key: "seconds",
        label: "Seconds",
        control: (field) =>
          NumberInput(h, {
            field,
            value: model.seconds,
            onChange: (value) => Message.ChangedSeconds({ value }),
            min: 0,
            max: 59,
          }),
      });

      return h.div
        .class("fd-showcase-narrow fd-number-input-cases__narrow")
        .children(h.div.class("fd-number-input-cases__pair").children(first, second));
    }

    if (form === true) {
      return h.form
        .class("fd-number-input-cases__form")
        .on("submit", Message.Submitted(), { preventDefault: true })
        .children(
          first,
          Button(h, { label: "Save", type: "submit", variant: "primary" }),
          h.p.attr("role", "status").children(model.saved === null ? "" : `Saved ${model.saved}`),
          h.p.class("sr-only").attr("role", "log").children(JSON.stringify(model.sent)),
        );
    }

    return h.div.class(width).children(first);
  },
});

const stars = { label: "Star cost", min: 1, max: 2147483647 } as const;

const minutes = { label: "Minutes", min: 0, max: 1440 } as const;

/** Number input props for the workbench, the story and tests. */
export const numberInputExamples = {
  filled: { props: { ...minutes, value: 25 } },
  empty: { props: minutes },
  hint: {
    props: { label: "Days after completion", value: 3, min: 1, max: 365, hint: "Every 3 days" },
  },
  error: { props: { ...stars, error: "Enter how many stars it costs" } },
  disabled: { props: { ...minutes, value: 25, disabled: true } },
  optional: { props: { ...minutes, optional: true } },
  atMinimum: { props: { ...minutes, value: 0 } },
  atMaximum: { props: { ...minutes, value: 1440 } },
  stepped: { props: { label: "Screensaver seconds", value: 30, min: 0, max: 600, step: 5 } },
  large: { props: { ...stars, value: 2147483647, narrow: true } },
  pair: { props: { ...minutes, value: 1440, pair: true } },
  form: { props: { ...minutes, value: 25, form: true } },
  lockedOnSave: { props: { ...minutes, value: 25, form: true, locksOnSave: true } },
} as const;

/** Number input states as cases. */
export const NumberInputCases = Case.make(NumberInputExample, numberInputExamples);

const RewardMessage = UiSchema.TaggedEnum({ ChangedReward: { value: Schema.String } });

/** Every state of Number input, for the library overview. */
export const NumberInputShowcase = Html.component({
  name: "NumberInputShowcase",
  model: Schema.Struct({ reward: Schema.String }),
  message: RewardMessage,
}).make({
  init: () => ({ reward: "Movie night" }),
  update: {
    ChangedReward: ($, { value }) => $.evolve({ reward: value }),
  },
  view: (h, model) => {
    const show = (key: keyof typeof numberInputExamples) =>
      h.div
        .key(key)
        .class("fd-number-input-cases__cell")
        .children(NumberInputExample(h, { key, props: numberInputExamples[key].props }));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Empty and filled", show("filled"), show("empty"), show("hint")),
      ShowcaseRow(h, "States", show("error"), show("disabled"), show("optional")),
      ShowcaseRow(h, "Limits and steps", show("atMinimum"), show("atMaximum"), show("stepped")),
      ShowcaseRow(h, "Large and side by side", show("large"), show("pair")),
      ShowcaseRow(
        h,
        "In a card",
        h.div.class("fd-number-input-cases__cell").children(
          Card(h, {
            title: "Add a reward",
            headingLevel: 3,
            children: [
              Field(h, {
                key: "reward",
                label: "Reward name",
                control: (field) =>
                  Input(h, {
                    field,
                    value: model.reward,
                    onInput: (value) => RewardMessage.ChangedReward({ value }),
                  }),
              }),
              NumberInputExample(h, {
                key: "cost",
                props: { label: "Star cost", value: 20, min: 1 },
              }),
              NumberInputExample(h, {
                key: "stock",
                props: { label: "How many", value: 1, min: 1, max: 9, optional: true },
              }),
            ],
          }),
        ),
      ),
    );
  },
});

/** Number input's entry in the library overview. */
export const showcase: Showcase = {
  group: "Forms",
  name: "Number input",
  component: NumberInputShowcase,
};
