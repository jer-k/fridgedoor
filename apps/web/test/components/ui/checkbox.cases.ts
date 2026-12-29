import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Badge } from "../../../src/components/ui/badge.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox, CheckboxGroup } from "../../../src/components/ui/checkbox.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  ToggledBox: { id: Schema.String, checked: Schema.Boolean },
  ChangedDays: { id: Schema.String, days: Schema.Array(Schema.String) },
  OpenedChore: { id: Schema.String },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  checked: Schema.Record(Schema.String, Schema.Boolean),
  picked: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  sent: Schema.Array(Schema.String),
});

type Model = typeof model.Type;

const init = (): Model => ({ checked: {}, picked: {}, sent: [] });

const fixtures = ["field", "alone", "weekdays", "errands", "activities", "chores"] as const;

export const checkboxExampleProps = Schema.Struct({
  fixture: Schema.Literals(fixtures),
  label: Schema.String,
  checked: Schema.optional(Schema.Boolean),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  disabledChoice: Schema.optional(Schema.String),
  layout: Schema.optional(Schema.Literals(["inline", "stacked"])),
  /** Leaves out the padding and the log of messages. */
  embedded: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  refuses: Schema.optional(Schema.Boolean),
});

type Props = typeof checkboxExampleProps.Type;

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => ({
  value: day,
  label: day,
}));

const errands = [
  { value: "bins", label: "Take the recycling and food scraps out before the truck comes" },
  { value: "dog", label: "Walk the dog around the reservoir and refill the water bowl" },
  {
    value: "word",
    label: "Supercalifragilisticexpialidocioushouseholderrandwithoutanyspaces",
  },
];

const activities = [
  { value: "pickup", label: "School pickup" },
  { value: "homework", label: "Homework time" },
  { value: "games", label: "Family game night" },
];

const chores = [
  { id: "bag", title: "Pack school bag", detail: "Kit · Morning", late: false, done: true },
  { id: "table", title: "Set the table", detail: "Kit · Evening", late: true, done: false },
  { id: "plants", title: "Water the plants", detail: "Alex · Evening", late: false, done: false },
] as const;

const chore = (
  h: Html.H<Message>,
  state: Model,
  props: Props,
  { id, title, detail, late, done }: (typeof chores)[number],
): View.Element<Message> => {
  const checked = state.checked[id] ?? done;
  const badge = checked ? "Done" : late ? "Late" : "";

  return ListRow(h, {
    key: id,
    title,
    detail,
    leading: Checkbox(h, {
      label: `Done: ${title}`,
      checked,
      disabled: props.disabled,
      onToggle: (next) => Message.ToggledBox({ id, checked: next }),
    }),
    trailing:
      badge === ""
        ? undefined
        : Badge(h, { label: badge, tone: badge === "Done" ? "accent" : "warning" }),
    onPress: id === "table" ? Message.OpenedChore({ id }) : undefined,
  });
};

const content = (h: Html.H<Message>, state: Model, props: Props): View.Node<Message> => {
  const { fixture, label, hint, error, disabled } = props;

  switch (fixture) {
    case "field":
      return Field(h, {
        key: "field",
        kind: "checkbox",
        label,
        hint,
        error,
        disabled,
        control: (field) =>
          Checkbox(h, {
            field,
            checked: state.checked["field"] ?? props.checked === true,
            onToggle: (checked) => Message.ToggledBox({ id: "field", checked }),
          }),
      });
    case "alone":
      return Checkbox(h, {
        label,
        disabled,
        checked: state.checked["alone"] ?? props.checked === true,
        onToggle: (checked) => Message.ToggledBox({ id: "alone", checked }),
      });
    case "weekdays":
    case "errands":
    case "activities": {
      const items = { weekdays, errands, activities }[fixture].map((item) => ({
        ...item,
        disabled: item.value === props.disabledChoice,
      }));

      return Field(h, {
        key: fixture,
        kind: "group",
        label,
        hint,
        error,
        disabled,
        control: (field) =>
          CheckboxGroup(h, {
            field,
            layout: props.layout,
            options: items,
            value: state.picked[fixture] ?? [items[0]?.value ?? ""],
            onChange: (days) => Message.ChangedDays({ id: fixture, days }),
          }),
      });
    }

    case "chores":
      return Card(h, {
        title: label,
        headingLevel: 3,
        children: [
          List(h, {
            label: `${label} list`,
            children: chores.map((item) => chore(h, state, props, item)),
          }),
        ],
      });
  }
};

const sent = (state: Model, line: string) => [...state.sent, line];

const framed = (h: Html.H<Message>, state: Model, props: Props) =>
  h.div
    .attr("dir", props.rtl === true ? "rtl" : "ltr")
    .class(props.narrow === true ? "w-full max-w-[320px] min-w-0" : "min-w-0")
    .children(content(h, state, props));

export const CheckboxExample = Html.component({
  name: "CheckboxExample",
  props: checkboxExampleProps,
  model,
  message: Message,
}).make({
  init,
  update: {
    ToggledBox: ($, { id, checked }) =>
      $.evolve({
        checked: $.props.refuses === true ? $.model.checked : { ...$.model.checked, [id]: checked },
        sent: sent($.model, `${id} ${checked}`),
      }),
    ChangedDays: ($, { id, days }) =>
      $.evolve({
        picked: $.props.refuses === true ? $.model.picked : { ...$.model.picked, [id]: days },
        sent: sent($.model, `${id} ${days.join("+")}`),
      }),
    OpenedChore: ($, { id }) => $.evolve({ sent: sent($.model, `open ${id}`) }),
  },
  view: (h, state) =>
    h.props.embedded === true
      ? framed(h, state, h.props)
      : h.div
          .class("grid min-w-0 gap-5 p-4")
          .children(
            framed(h, state, h.props),
            h.output
              .class("min-w-0 text-caption text-muted wrap-anywhere")
              .children(`Sent: ${state.sent.join(", ")}`),
          ),
});

const setting = { fixture: "field", label: "Remind me the night before" } as const;

const days = { fixture: "weekdays", label: "Repeat on" } as const;

const evening = { fixture: "chores", label: "Kit's evening chores" } as const;

export const checkboxExamples = {
  setting: { props: setting },
  ticked: { props: { ...setting, checked: true } },
  hint: { props: { ...setting, hint: "Shown on the wall" } },
  error: { props: { ...setting, error: "Tick this to save the reminder" } },
  tickedError: { props: { ...setting, checked: true, error: "Ask a grown-up first" } },
  disabled: { props: { ...setting, hint: "Set by a grown-up", disabled: true } },
  tickedDisabled: { props: { ...setting, checked: true, disabled: true } },
  long: {
    props: {
      ...setting,
      label: "Remind everyone to take the recycling and the garden waste out before bed",
      hint: "Supercalifragilisticexpialidocioushouseholdreminderwithextrabells",
      narrow: true,
    },
  },
  rtl: { props: { fixture: "field", label: "ذكّرني الليلة السابقة", rtl: true, checked: true } },
  refused: { props: { ...setting, refuses: true } },
  alone: { props: { fixture: "alone", label: "Done: Buy milk" } },
  aloneDisabled: { props: { fixture: "alone", label: "Done: Buy eggs", disabled: true } },
  weekdays: { props: { ...days, layout: "inline", narrow: true } },
  weekdaysError: {
    props: { ...days, layout: "inline", error: "Choose at least two days", narrow: true },
  },
  weekdaysDisabled: { props: { ...days, layout: "inline", disabled: true } },
  oneDisabled: { props: { ...days, layout: "inline", disabledChoice: "Wed" } },
  errands: {
    props: { fixture: "errands", label: "Errands to include", layout: "stacked", narrow: true },
  },
  refusedDays: { props: { ...days, layout: "inline", refuses: true } },
  activitiesInline: {
    props: { fixture: "activities", label: "Activities to show", layout: "inline" },
  },
  activitiesStacked: {
    props: { fixture: "activities", label: "Activities to show", layout: "stacked" },
  },
  chores: { props: evening },
  choresNarrow: { props: { ...evening, narrow: true } },
  choresRefused: { props: { ...evening, label: "Chores awaiting approval", refuses: true } },
} as const;

export const CheckboxCases = Case.make(CheckboxExample, checkboxExamples);

export const CheckboxShowcase = Html.component({
  name: "CheckboxShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof checkboxExamples, heading: string) =>
      h.div
        .key(key)
        .class("grid min-w-0 gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          CheckboxExample(h, {
            key,
            props: {
              ...checkboxExamples[key].props,
              embedded: true,
              ...(checkboxExamples[key].props.fixture === "weekdays" && { narrow: true }),
            },
          }),
        );

    return h.div
      .class("@container mx-auto grid w-full min-w-0 max-w-5xl gap-6")
      .children(
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("setting", "Unchecked"),
            show("ticked", "Checked"),
            show("hint", "Hint"),
            show("error", "Error"),
            show("tickedError", "Checked with error"),
            show("disabled", "Disabled"),
            show("tickedDisabled", "Checked and disabled"),
            show("refused", "Refused update"),
          ),
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("alone", "Accessible label only"),
            show("aloneDisabled", "Accessible label only, disabled"),
            show("long", "Long text"),
            show("rtl", "Right to left"),
          ),
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("weekdays", "Choice group"),
            show("weekdaysError", "Choice group with error"),
            show("weekdaysDisabled", "Disabled group"),
            show("oneDisabled", "One disabled choice"),
            show("activitiesInline", "Inline layout"),
            show("activitiesStacked", "Stacked layout"),
            show("errands", "Long choices"),
            show("refusedDays", "Refused group update"),
          ),
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("chores", "In interactive rows"),
            show("choresRefused", "Rows with refused updates"),
          ),
      );
  },
});

export const showcase: Showcase = { group: "Forms", name: "Checkbox", component: CheckboxShowcase };
