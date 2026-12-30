import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Field, type FieldText } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Separator } from "../../../src/components/ui/separator.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  ToggledSetting: { key: Schema.String, checked: Schema.Boolean },
});

type Message = typeof Message.Type;

const Settings = Schema.Record(Schema.String, Schema.Boolean);

export const switchExampleProps = Schema.Struct({
  label: Schema.String,
  checked: Schema.Boolean,
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  labelHidden: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  refuses: Schema.optional(Schema.Boolean),
});

const row = <M>(
  h: Html.H<M>,
  text: FieldText,
  checked: boolean,
  onToggle: (checked: boolean) => M,
): View.Node<M> =>
  Field(h, {
    ...text,
    kind: "switch",
    control: (field) => Switch(h, { field, checked, onToggle }),
  });

export const SwitchExample = Html.component({
  name: "SwitchExample",
  props: switchExampleProps,
  model: Schema.Struct({ picked: Schema.NullOr(Schema.Boolean), asked: Schema.Int }),
  message: Message,
}).make({
  init: () => ({ picked: null, asked: 0 }),
  update: {
    ToggledSetting: ($, { checked }) =>
      $.evolve({
        picked: $.props.refuses === true ? $.model.picked : checked,
        asked: $.model.asked + 1,
      }),
  },
  view: (h, { picked, asked }) => {
    const { label, hint, error, disabled, labelHidden, narrow, rtl } = h.props;
    const checked = picked ?? h.props.checked;

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-4 p-4 font-sans text-body font-normal text-ink")
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div
          .class(narrow === true ? "w-full max-w-[320px] min-w-0" : "min-w-0")
          .children(
            h.div
              .class("w-full max-w-96 min-w-0")
              .children(
                row(
                  h,
                  { key: "example", label, hint, error, disabled, labelHidden },
                  checked,
                  (next) => Message.ToggledSetting({ key: "example", checked: next }),
                ),
              ),
          ),
        h.output
          .class("min-w-0 text-caption text-muted wrap-anywhere")
          .children(`${checked ? "On" : "Off"}. Presses: ${asked}`),
      );
  },
});

const remind = { label: "Remind me", checked: true } as const;

const longLabel = "Remind everyone to take the recycling and the garden waste out tonight";

export const switchExamples = {
  on: { props: remind },
  off: { props: { ...remind, checked: false } },
  hint: { props: { ...remind, hint: "A nudge on the wall at six" } },
  error: { props: { ...remind, checked: false, error: "Turn reminders on to add a time" } },
  disabledOn: { props: { ...remind, disabled: true } },
  disabledOff: { props: { ...remind, checked: false, disabled: true } },
  long: { props: { ...remind, label: longLabel, narrow: true } },
  unbroken: {
    props: {
      ...remind,
      label: "Supercalifragilisticexpialidocioushouseholdreminder",
      narrow: true,
    },
  },
  rtl: { props: { label: "ذكّرني", hint: "تنبيه على الحائط", checked: true, rtl: true } },
  labelHidden: { props: { ...remind, labelHidden: true } },
  narrow: { props: { ...remind, hint: "A nudge on the wall", narrow: true } },
  refused: {
    props: { ...remind, checked: false, hint: "Only a parent can change this", refuses: true },
  },
} as const;

export const SwitchCases = Case.make(SwitchExample, switchExamples);

const examples: ReadonlyArray<readonly [string, string, typeof switchExampleProps.Type]> = [
  ["on", "On", switchExamples.on.props],
  ["off", "Off", switchExamples.off.props],
  ["hint", "With hint", switchExamples.hint.props],
  ["error", "Error", switchExamples.error.props],
  ["disabled-on", "On and disabled", switchExamples.disabledOn.props],
  ["disabled-off", "Off and disabled", switchExamples.disabledOff.props],
  ["refused", "Refused update", switchExamples.refused.props],
  ["hidden", "Accessible label only", switchExamples.labelHidden.props],
];

const settings = [
  { key: "dinner", label: "Dinner reminders", checked: true },
  { key: "bins", label: "Bin night", checked: false },
  { key: "walk", label: "Dog walk", checked: true },
];

export const SwitchShowcase = Html.component({
  name: "SwitchShowcase",
  model: Schema.Struct({ settings: Settings }),
  message: Message,
}).make({
  init: () => ({ settings: {} }),
  update: {
    ToggledSetting: ($, { key, checked }) =>
      $.evolve({
        settings: key === "refused" ? $.model.settings : { ...$.model.settings, [key]: checked },
      }),
  },
  view: (h, model) => {
    const show = (key: string, props: typeof switchExampleProps.Type, width = "max-w-80") =>
      h.div
        .key(key)
        .attr("dir", props.rtl === true ? "rtl" : "ltr")
        .class("w-full min-w-0", width)
        .children(
          row(h, { ...props, key }, model.settings[key] ?? props.checked, (checked) =>
            Message.ToggledSetting({ key, checked }),
          ),
        );

    const example = (key: string, label: string, props: typeof switchExampleProps.Type) =>
      h.div
        .key(key)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(h.p.class("m-0 text-caption text-muted").children(label), show(key, props));

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, children: ["States"] }),
            h.div
              .class("grid min-w-0 grid-cols-1 items-start gap-5 @2xl:grid-cols-2")
              .children(...examples.map(([key, label, props]) => example(key, label, props))),
          ),
        h.section.class("grid min-w-0 grid-cols-1 gap-3").children(
          Heading(h, { level: 3, children: ["In a card"] }),
          h.div.class("w-full max-w-96 min-w-0").children(
            Card(h, {
              title: "Household reminders",
              headingLevel: 3,
              children: settings.flatMap(({ key, label, checked }, index) => [
                index > 0 && Separator(h),
                show(key, { label, checked }, "max-w-none"),
              ]),
            }),
          ),
        ),
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, children: ["Content and direction"] }),
            h.div
              .class("grid min-w-0 grid-cols-1 items-start gap-5 @2xl:grid-cols-2")
              .children(
                example("long", "Long label at 320px", switchExamples.long.props),
                example("unbroken", "Unbroken label at 320px", switchExamples.unbroken.props),
                example("rtl", "Right to left", switchExamples.rtl.props),
              ),
          ),
      );
  },
});

export const showcase: Showcase = { group: "Forms", name: "Switch", component: SwitchShowcase };
