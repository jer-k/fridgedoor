import { maxRewardStarCost } from "@fridgedoor/domain/rewards";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { NumberInput } from "../../../src/components/ui/number-input.ts";
import type { Showcase } from "./showcase.ts";

const Amount = Schema.NullOr(Schema.Finite);

const Message = UiSchema.TaggedEnum({
  ChangedAmount: { value: Amount },
  ChangedSeconds: { value: Amount },
  ChangedName: { value: Schema.String },
  Submitted: {},
});

export const numberInputExampleProps = Schema.Struct({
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
  props: numberInputExampleProps,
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

    const narrowWidth = "w-full min-w-0 max-w-[320px]";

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
        .class(
          `${narrowWidth} grid grid-cols-[repeat(auto-fit,minmax(min(100%,calc(var(--fd-orchard-target-size)*2+3.2em)),1fr))] gap-3`,
        )
        .children(first, second);
    }

    if (form === true) {
      return h.form
        .class("grid gap-3")
        .on("submit", Message.Submitted(), { preventDefault: true })
        .children(
          first,
          Button(h, { label: "Save", type: "submit", variant: "primary" }),
          h.p.attr("role", "status").children(model.saved === null ? "" : `Saved ${model.saved}`),
          h.p.class("sr-only").attr("role", "log").children(JSON.stringify(model.sent)),
        );
    }

    return h.div.class(narrow === true ? narrowWidth : "").children(first);
  },
});

const stars = { label: "Star cost", min: 1, max: maxRewardStarCost } as const;

const minutes = { label: "Minutes", min: 0, max: 1440 } as const;

export const numberInputExamples = {
  filled: { props: { ...minutes, value: 25 } },
  empty: { props: minutes },
  hint: {
    props: {
      label: "Days after completion",
      value: 3,
      min: 1,
      max: 365,
      hint: "Enter 1 to 365 days",
    },
  },
  error: { props: { ...stars, error: "Enter how many stars it costs" } },
  disabled: { props: { ...minutes, value: 25, disabled: true } },
  optional: { props: { ...minutes, optional: true } },
  atMinimum: { props: { ...minutes, value: 0 } },
  atMaximum: { props: { ...minutes, value: 1440 } },
  stepped: { props: { label: "Screensaver seconds", value: 30, min: 0, max: 600, step: 5 } },
  large: { props: { ...stars, value: maxRewardStarCost, narrow: true } },
  pair: { props: { ...minutes, value: 1440, pair: true } },
  form: { props: { ...minutes, value: 25, form: true } },
  lockedOnSave: { props: { ...minutes, value: 25, form: true, locksOnSave: true } },
} as const;

export const NumberInputCases = Case.make(NumberInputExample, numberInputExamples);

const RewardMessage = UiSchema.TaggedEnum({ ChangedReward: { value: Schema.String } });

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
    const show = (key: keyof typeof numberInputExamples, heading: string) =>
      h.div
        .key(key)
        .class("grid w-full min-w-0 grid-cols-1 self-start gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          NumberInputExample(h, { key, props: numberInputExamples[key].props }),
        );

    return h.div
      .class(
        "mx-auto grid w-full min-w-0 max-w-5xl grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-5",
      )
      .children(
        show("filled", "Filled"),
        show("empty", "Empty"),
        show("hint", "Hint"),
        show("error", "Error"),
        show("disabled", "Disabled"),
        show("optional", "Optional"),
        show("atMinimum", "At minimum"),
        show("atMaximum", "At maximum"),
        show("stepped", "Five-second steps"),
        show("large", "Maximum star cost"),
        show("pair", "Minutes and seconds"),
        h.div.class("grid w-full min-w-0 grid-cols-1 self-start gap-2").children(
          Heading(h, { level: 3, children: ["Reward card"] }),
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
                props: { ...stars, value: 20 },
              }),
              NumberInputExample(h, {
                key: "stock",
                props: { label: "How many", value: 1, min: 1, max: 9, optional: true },
              }),
            ],
          }),
        ),
      );
  },
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Number input",
  component: NumberInputShowcase,
};
