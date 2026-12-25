import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { CheckRow } from "../../../src/components/ui/check-row.ts";
import { List } from "../../../src/components/ui/list-row.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  ToggledRow: { id: Schema.String, checked: Schema.Boolean },
  ClickedMove: { id: Schema.String },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  checked: Schema.Record(Schema.String, Schema.Boolean),
  sent: Schema.Array(Schema.String),
});

type Model = typeof model.Type;

const exampleProps = Schema.Struct({
  fixture: Schema.Literals(["one", "chores", "items", "aisle"]),
  title: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  warning: Schema.optional(Schema.Boolean),
  checked: Schema.optional(Schema.Boolean),
  locked: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  detailBeside: Schema.optional(Schema.Boolean),
  /** Leaves out the padding and the log of messages. */
  embedded: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

type Props = typeof exampleProps.Type;

type Row = {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly state?: string | undefined;
  readonly warning?: boolean | undefined;
  readonly checked?: boolean | undefined;
  readonly locked?: boolean | undefined;
  readonly disabled?: boolean | undefined;
};

/** The slots Chores on Today draws, with the data of its own cases. */
const chores: ReadonlyArray<Row> = [
  { id: "table", title: "Set the table", detail: "Ada, Max", state: "Saving…", locked: true },
  { id: "bag-ada", title: "Pack swim bag", detail: "Ada · Morning", checked: true },
  { id: "bag-max", title: "Pack swim bag", detail: "Max · Morning" },
  { id: "herbs", title: "Water the herbs", state: "Skipped", disabled: true },
  {
    id: "towels",
    title: "Hang up the towels",
    state: "Missed",
    warning: true,
    disabled: true,
  },
  { id: "recycling", title: "Take out recycling", state: "Late", warning: true },
  { id: "dog", title: "Walk the dog", detail: "Ada · Shared", locked: true },
];

/** Shared list items as Lists draws them, the finished ones last. */
const items: ReadonlyArray<Row> = [
  { id: "milk", title: "Milk" },
  { id: "eggs", title: "Eggs", locked: true },
  { id: "rice", title: "Basmati rice\nThe big bag, not the small one" },
  { id: "word", title: "Supercalifragilisticexpialidociouswholegrainbreakfastcereal" },
  { id: "pears", title: "Pears", checked: true },
  { id: "bread", title: "Bread", checked: true },
];

const list = (h: Html.H<Message>, state: Model, props: Props): View.Element<Message> => {
  const { detailBeside, fixture } = props;

  const one: Row = {
    id: "one",
    title: props.title ?? "Unload the dishwasher",
    detail: props.detail,
    state: props.state,
    warning: props.warning,
    checked: props.checked,
    locked: props.locked,
    disabled: props.disabled,
  };

  const rows: ReadonlyArray<Row> = { one: [one], chores, items, aisle: items }[fixture];

  const ticked = (row: Row) => state.checked[row.id] ?? row.checked === true;

  return List(h, {
    label: fixture === "chores" ? "Example chores" : `Example ${fixture}`,
    children: rows.map((row, index) => {
      const previous = rows[index - 1];

      return CheckRow(h, {
        key: row.id,
        title: row.title,
        detail: row.detail,
        state: row.state,
        stateTone: row.warning === true ? "warning" : "muted",
        checked: ticked(row),
        locked: row.locked,
        disabled: row.disabled,
        detailBeside,
        separated:
          fixture !== "chores" && previous !== undefined && ticked(row) && !ticked(previous),
        completionAction: fixture === "chores" ? `${row.id}:${ticked(row)}` : undefined,
        onToggle: (checked) => Message.ToggledRow({ id: row.id, checked }),
        trailing:
          fixture === "aisle"
            ? Button(h, {
                label: "Move",
                accessibleLabel: `Move ${row.title}`,
                onPress: Message.ClickedMove({ id: row.id }),
              })
            : undefined,
      });
    }),
  });
};

export const CheckRowExample = Html.component({
  name: "CheckRowExample",
  props: exampleProps,
  model,
  message: Message,
}).make({
  init: (): Model => ({ checked: {}, sent: [] }),
  update: {
    ToggledRow: ($, { id, checked }) =>
      $.evolve({
        checked: { ...$.model.checked, [id]: checked },
        sent: [...$.model.sent, `${id} ${checked}`],
      }),
    ClickedMove: ($, { id }) => $.evolve({ sent: [...$.model.sent, `move ${id}`] }),
  },
  view: (h, state) => {
    const card = Card(h, { children: [list(h, state, h.props)] });

    const framed = h.div
      .attr("dir", h.props.rtl === true ? "rtl" : "ltr")
      .style({ inlineSize: h.props.narrow === true ? "320px" : "30rem", maxInlineSize: "100%" })
      .children(card);

    return h.props.embedded === true
      ? framed
      : h.div
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(framed, h.output(`Sent: ${state.sent.join(", ")}`));
  },
});

/** CheckRow props for the workbench, the story and tests. */
export const checkRowExamples = {
  one: { props: { fixture: "one", detail: "Robin, Jules · Morning" } },
  chores: { props: { fixture: "chores" } },
  choresBeside: { props: { fixture: "chores", detailBeside: true } },
  choresNarrow: { props: { fixture: "chores", narrow: true } },
  items: { props: { fixture: "items", narrow: true } },
  aisle: { props: { fixture: "aisle", narrow: true } },
  rtl: {
    props: {
      fixture: "one",
      title: "أفرغ غسالة الصحون",
      detail: "صباحًا",
      state: "متأخر",
      warning: true,
      rtl: true,
      narrow: true,
    },
  },
} as const;

/** CheckRow states as cases. */
export const CheckRowCases = Case.make(CheckRowExample, checkRowExamples);

/** Every use and state of CheckRow, for the library overview. */
export const CheckRowShowcase = Html.component({
  name: "CheckRowShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof checkRowExamples) =>
      h.div
        .key(key)
        .style({ maxInlineSize: "100%" })
        .children(
          CheckRowExample(h, {
            key,
            props: { ...checkRowExamples[key].props, embedded: true },
          }),
        );

    return h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(h, "Chores and their states", show("chores"), show("choresBeside")),
        ShowcaseRow(h, "List items, alone and beside a button", show("items"), show("aisle")),
        ShowcaseRow(h, "Right to left", show("rtl")),
      );
  },
});

/** CheckRow's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "CheckRow", component: CheckRowShowcase };
