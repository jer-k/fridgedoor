import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Badge } from "../../../src/components/ui/badge.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox, CheckboxGroup } from "../../../src/components/ui/checkbox.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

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

const fixtures = ["field", "alone", "weekdays", "errands", "chores"] as const;

const exampleProps = Schema.Struct({
  fixture: Schema.Literals(fixtures),
  label: Schema.String,
  checked: Schema.optional(Schema.Boolean),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  disabledChoice: Schema.optional(Schema.String),
  /** Leaves out the padding and the log of messages. */
  embedded: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  refuses: Schema.optional(Schema.Boolean),
});

type Props = typeof exampleProps.Type;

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

const chores = [
  { id: "bag", title: "Pack school bag", detail: "Kit · Morning", badge: "Done", done: true },
  { id: "table", title: "Set the table", detail: "Kit · Evening", badge: "Late", done: false },
  { id: "plants", title: "Water the plants", detail: "Alex · Evening", badge: "", done: false },
] as const;

const chore = (
  h: Html.H<Message>,
  state: Model,
  props: Props,
  { id, title, detail, badge, done }: (typeof chores)[number],
): View.Element<Message> => {
  const checked = state.checked[id] ?? done;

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
    case "errands": {
      const items = (fixture === "weekdays" ? weekdays : errands).map((item) => ({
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
    .style(props.narrow === true ? { inlineSize: "320px", maxInlineSize: "100%" } : {})
    .children(content(h, state, props));

export const CheckboxExample = Html.component({
  name: "CheckboxExample",
  props: exampleProps,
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
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(framed(h, state, h.props), h.output(`Sent: ${state.sent.join(", ")}`)),
});

const setting = { fixture: "field", label: "Remind me the night before" } as const;

const days = { fixture: "weekdays", label: "Repeat on" } as const;

const evening = { fixture: "chores", label: "Kit's evening chores" } as const;

/** Checkbox props for the workbench, the story and tests. */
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
  weekdays: { props: { ...days, narrow: true } },
  weekdaysError: { props: { ...days, error: "Pick at least one day", narrow: true } },
  weekdaysDisabled: { props: { ...days, disabled: true } },
  oneDisabled: { props: { ...days, disabledChoice: "Wed" } },
  errands: { props: { fixture: "errands", label: "Errands to include", narrow: true } },
  refusedDays: { props: { ...days, refuses: true } },
  chores: { props: evening },
  choresNarrow: { props: { ...evening, narrow: true } },
  choresRefused: { props: { ...evening, refuses: true } },
} as const;

/** Checkbox states as cases. */
export const CheckboxCases = Case.make(CheckboxExample, checkboxExamples);

/** Every use and state of Checkbox, for the library overview. */
export const CheckboxShowcase = Html.component({
  name: "CheckboxShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: string, props: Props) =>
      h.div
        .key(key)
        .style({ maxInlineSize: "100%" })
        .children(CheckboxExample(h, { key, props: { ...props, embedded: true } }));

    const examples = checkboxExamples;

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "A form setting",
        show("setting", examples.setting.props),
        show("ticked", examples.ticked.props),
        show("hint", examples.hint.props),
        show("error", examples.error.props),
        show("ticked-error", examples.tickedError.props),
        show("disabled", examples.disabled.props),
        show("ticked-disabled", examples.tickedDisabled.props),
      ),
      ShowcaseRow(
        h,
        "Long text, right to left and on its own",
        show("long", examples.long.props),
        show("rtl", examples.rtl.props),
        show("alone", examples.alone.props),
        show("alone-disabled", examples.aloneDisabled.props),
      ),
      ShowcaseRow(
        h,
        "A set of choices",
        show("weekdays", examples.weekdays.props),
        show("weekdays-error", { ...examples.weekdaysError.props, label: "Practice on" }),
        show("weekdays-disabled", {
          ...examples.weekdaysDisabled.props,
          label: "Bins go out on",
        }),
        show("one-disabled", { ...examples.oneDisabled.props, label: "Swimming on" }),
        show("errands", examples.errands.props),
      ),
      ShowcaseRow(h, "Ticking off chores", show("chores", examples.choresNarrow.props)),
    );
  },
});

/** Checkbox's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Checkbox", component: CheckboxShowcase };
