import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Field, type FieldText } from "../../../src/components/ui/field.ts";
import { Separator } from "../../../src/components/ui/separator.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  ToggledSetting: { key: Schema.String, checked: Schema.Boolean },
});

type Message = typeof Message.Type;

const Settings = Schema.Record(Schema.String, Schema.Boolean);

const exampleProps = Schema.Struct({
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
  props: exampleProps,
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
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .attr("dir", rtl === true ? "rtl" : "ltr")
      .children(
        h.div
          .class(narrow === true ? "fd-showcase-narrow" : "fd-showcase-row")
          .children(
            h.div
              .style({ inlineSize: "100%", maxInlineSize: "24rem" })
              .children(
                row(
                  h,
                  { key: "example", label, hint, error, disabled, labelHidden },
                  checked,
                  (next) => Message.ToggledSetting({ key: "example", checked: next }),
                ),
              ),
          ),
        h.output(`${checked ? "On" : "Off"}. Presses: ${asked}`),
      );
  },
});

const remind = { label: "Remind me", checked: true } as const;

const longLabel = "Remind everyone to take the recycling and the garden waste out tonight";

/** Switch props for the workbench, the story and tests. */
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

/** Switch states as cases. */
export const SwitchCases = Case.make(SwitchExample, switchExamples);

const examples: ReadonlyArray<readonly [string, typeof exampleProps.Type]> = [
  ["off", switchExamples.off.props],
  ["hint", switchExamples.hint.props],
  ["error", switchExamples.error.props],
  ["disabled-on", switchExamples.disabledOn.props],
  ["disabled-off", switchExamples.disabledOff.props],
  ["refused", switchExamples.refused.props],
  ["hidden", switchExamples.labelHidden.props],
];

const settings = [
  { key: "dinner", label: "Dinner reminders", checked: true },
  { key: "bins", label: "Bin night", checked: false },
  { key: "walk", label: "Dog walk", checked: true },
];

/** Every state of Switch, for the library overview. */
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
    const show = (key: string, props: typeof exampleProps.Type, width = "20rem") =>
      h.div
        .key(key)
        .attr("dir", props.rtl === true ? "rtl" : "ltr")
        .style({ inlineSize: width, maxInlineSize: "100%" })
        .children(
          row(h, { ...props, key }, model.settings[key] ?? props.checked, (checked) =>
            Message.ToggledSetting({ key, checked }),
          ),
        );

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "States", ...examples.map(([key, props]) => show(key, props))),
      ShowcaseRow(
        h,
        "In a card",
        h.div.style({ inlineSize: "24rem", maxInlineSize: "100%" }).children(
          Card(h, {
            title: "Household reminders",
            headingLevel: 3,
            children: settings.flatMap(({ key, label, checked }, index) => [
              index > 0 && Separator(h),
              show(key, { label, checked }, "100%"),
            ]),
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and right-to-left",
        show("long", switchExamples.long.props),
        show("unbroken", switchExamples.unbroken.props),
        show("rtl", switchExamples.rtl.props),
      ),
    );
  },
});

/** Switch's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Switch", component: SwitchShowcase };
