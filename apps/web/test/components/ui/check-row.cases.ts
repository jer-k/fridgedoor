import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { CheckRow } from "../../../src/components/ui/check-row.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { List } from "../../../src/components/ui/list-row.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  ToggledRow: { id: Schema.String, checked: Schema.Boolean },
  ClickedMove: { id: Schema.String, title: Schema.String },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  checked: Schema.Record(Schema.String, Schema.Boolean),
  sent: Schema.Array(Schema.String),
  moving: Schema.NullOr(Schema.String),
});

type Model = typeof model.Type;

export const checkRowExampleProps = Schema.Struct({
  fixture: Schema.Literals(["one", "chores", "items", "aisle"]),
  title: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  warning: Schema.optional(Schema.Boolean),
  checked: Schema.optional(Schema.Boolean),
  loading: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  detailBeside: Schema.optional(Schema.Boolean),
  moveButton: Schema.optional(Schema.Boolean),
  /** Fits the gallery column and shows feedback for the Move action. */
  embedded: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

type Props = typeof checkRowExampleProps.Type;

type Row = {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly state?: string | undefined;
  readonly warning?: boolean | undefined;
  readonly checked?: boolean | undefined;
  readonly loading?: boolean | undefined;
  readonly disabled?: boolean | undefined;
};

const saving = { title: "Set the table", detail: "Ada, Max", loading: true };

const skipped = { title: "Water the herbs", state: "Skipped", disabled: true };

const late = { title: "Take out recycling", state: "Late", warning: true };

const milk = { id: "milk", title: "Milk" };

const rice = { id: "rice", title: "Basmati rice\nThe big bag, not the small one" };

/** The slots Chores on Today draws, with the data of its own cases. */
const chores: ReadonlyArray<Row> = [
  { id: "table", ...saving },
  { id: "bag-ada", title: "Pack swim bag", detail: "Ada · Morning", checked: true },
  { id: "bag-max", title: "Pack swim bag", detail: "Max · Morning" },
  { id: "herbs", ...skipped },
  {
    id: "towels",
    title: "Hang up the towels",
    state: "Missed",
    warning: true,
    disabled: true,
  },
  { id: "recycling", ...late },
  { id: "dog", title: "Walk the dog", detail: "Ada · Shared", loading: true, state: "Saving…" },
];

/** Shared list items as Lists draws them, the finished ones last. */
const items: ReadonlyArray<Row> = [
  milk,
  { id: "eggs", title: "Eggs", loading: true },
  rice,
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
    loading: props.loading,
    disabled: props.disabled,
  };

  const rows: ReadonlyArray<Row> = { one: [one], chores, items, aisle: items }[fixture];
  const moveButton = fixture === "aisle" || props.moveButton === true;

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
        loading: row.loading,
        disabled: row.disabled,
        detailBeside,
        separated:
          fixture !== "chores" && previous !== undefined && ticked(row) && !ticked(previous),
        completionAction: fixture === "chores" ? `${row.id}:${ticked(row)}` : undefined,
        onToggle: (checked) => Message.ToggledRow({ id: row.id, checked }),
        trailing: moveButton
          ? Button(h, {
              label: "Move",
              accessibleLabel: `Move ${row.title}`,
              onPress: Message.ClickedMove({ id: row.id, title: row.title }),
            })
          : undefined,
      });
    }),
  });
};

export const CheckRowExample = Html.component({
  name: "CheckRowExample",
  props: checkRowExampleProps,
  model,
  message: Message,
}).make({
  init: (): Model => ({ checked: {}, sent: [], moving: null }),
  update: {
    ToggledRow: ($, { id, checked }) =>
      $.evolve({
        checked: { ...$.model.checked, [id]: checked },
        sent: [...$.model.sent, `${id} ${checked}`],
      }),
    ClickedMove: ($, { id, title }) =>
      $.evolve({ sent: [...$.model.sent, `move ${id}`], moving: title }),
  },
  view: (h, state) => {
    const framed = h.div
      .attr("dir", h.props.rtl === true ? "rtl" : "ltr")
      .class("w-full min-w-0")
      .children(Card(h, { children: [list(h, state, h.props)] }));

    return h.props.embedded === true
      ? h.div
          .class("grid min-w-0 gap-2")
          .children(
            framed,
            (h.props.fixture === "aisle" || h.props.moveButton === true) &&
              h.output
                .class("min-w-0 text-caption text-muted wrap-anywhere empty:sr-only")
                .children(state.moving === null ? "" : `Selected to move: ${state.moving}`),
          )
      : h.div
          .class("grid min-w-0 gap-5 p-4")
          .children(
            h.div
              .class(h.props.narrow === true ? "max-w-[320px]" : "max-w-[30rem]")
              .children(framed),
            h.output(`Sent: ${state.sent.join(", ")}`),
          );
  },
});

const dishwasher = {
  fixture: "one",
  title: "Unload the dishwasher",
  detail: "Robin, Jules · Morning",
} as const;

export const checkRowExamples = {
  one: { props: dishwasher },
  checked: { props: { ...dishwasher, checked: true } },
  beside: { props: { ...dishwasher, detailBeside: true } },
  late: { props: { fixture: "one", ...late } },
  saving: { props: { fixture: "one", ...saving } },
  updating: { props: { fixture: "one", ...saving, state: "Updating…" } },
  skipped: { props: { fixture: "one", ...skipped } },
  move: { props: { fixture: "one", title: milk.title, moveButton: true } },
  multiline: { props: { fixture: "one", title: rice.title, narrow: true } },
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

export const CheckRowCases = Case.make(CheckRowExample, checkRowExamples);

export const CheckRowShowcase = Html.component({
  name: "CheckRowShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof checkRowExamples, heading: string) =>
      h.div
        .key(key)
        .class("grid min-w-0 gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          CheckRowExample(h, {
            key,
            props: { ...checkRowExamples[key].props, embedded: true },
          }),
        );

    return h.div
      .class("@container mx-auto w-full min-w-0 max-w-5xl")
      .children(
        h.div
          .class("grid min-w-0 items-start gap-5 @3xl:grid-cols-2")
          .children(
            show("choresBeside", "Chores with inline details"),
            show("aisle", "Groceries with a separate action"),
            show("saving", "Loading"),
            show("skipped", "Disabled"),
            show("one", "Details below the title"),
            show("rtl", "Right to left"),
          ),
      );
  },
});

export const showcase: Showcase = { group: "Forms", name: "CheckRow", component: CheckRowShowcase };
