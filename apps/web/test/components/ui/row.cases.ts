import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Grid } from "../../../src/components/ui/grid.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { chevronLeft } from "../../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Stack } from "../../../src/components/ui/stack.ts";
import { Text } from "../../../src/components/ui/text.ts";
import { gaps, Row, rowAligns, rowJustifies, type Gap } from "../../../src/components/ui/row.ts";
import { frame, gapPixels, tile, unbroken } from "./piece-fixtures.ts";
import type { Showcase } from "./showcase.ts";

const GroupMessage = UiSchema.TaggedEnum({
  PressedControl: { name: Schema.String },
  PickedView: { view: Schema.String },
});

const groupModel = Schema.Struct({ pressed: Schema.String, view: Schema.String });

const init = () => ({ pressed: "nothing", view: "Week" });

const views = ["Day", "Week", "Month"].map((value) => ({ value, label: value }));

const press = (name: string) => GroupMessage.PressedControl({ name });

export const GroupedControls = Html.component({
  name: "GroupedControls",
  props: Schema.Struct({
    narrow: Schema.optional(Schema.Boolean),
    rtl: Schema.optional(Schema.Boolean),
  }),
  model: groupModel,
  message: GroupMessage,
}).make({
  init,
  update: {
    PressedControl: ($, { name }) => $.evolve({ pressed: name }),
    PickedView: ($, { view }) => $.evolve({ view }),
  },
  view: (h, { pressed, view }) => {
    const { rtl, narrow } = h.props;

    const navigation = Row(h, {
      children: [
        Button(h, {
          label: "Previous",
          icon: rtl ? chevronRight : chevronLeft,
          onPress: press("Previous"),
        }),
        Button(h, { label: "Today", onPress: press("Today") }),
        Button(h, {
          label: "Next",
          trailingIcon: rtl ? chevronLeft : chevronRight,
          onPress: press("Next"),
        }),
      ],
    });

    const actions = Row(h, {
      children: [
        SegmentedControl(h, {
          key: "calendar-view",
          label: "View",
          value: view,
          options: views,
          onSelect: (view) => GroupMessage.PickedView({ view }),
        }),
        Button(h, {
          label: "Add event",
          variant: "primary",
          icon: plus,
          onPress: press("Add event"),
        }),
      ],
    });

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-2", narrow && "w-full max-w-[320px]")
      .attr("dir", rtl ? "rtl" : undefined)
      .children(
        Row(h, {
          element: h.div.attrs({ role: "group", "aria-label": "Calendar view" }),
          gap: "medium",
          justify: "between",
          children: [navigation, actions],
        }),
        h.output.class("text-caption text-muted").children(`Pressed: ${pressed}. View: ${view}.`),
      );
  },
});

const Message = UiSchema.TaggedEnum({ Pressed: {} });

const model = Schema.Struct({ presses: Schema.Int });

const rowGrows = ["first", "last"] as const;

export const rowExampleProps = Schema.Struct({
  text: Schema.String,
  control: Schema.String,
  detail: Schema.optional(Schema.String),
  gap: Schema.optional(Schema.Literals(gaps)),
  align: Schema.optional(Schema.Literals(rowAligns)),
  justify: Schema.optional(Schema.Literals(rowJustifies)),
  grow: Schema.optional(Schema.Literals(rowGrows)),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const sample = <M>(
  h: Html.H<M>,
  { align, control, detail, gap, grow, justify, narrow, rtl, text }: typeof rowExampleProps.Type,
  onPress: M,
) => {
  const words = tile(
    h,
    text,
    detail !== undefined && h.span.class("block text-caption text-muted").children(detail),
  );

  const button = Button(h, { label: control, onPress });

  return h.div
    .class("min-w-0", narrow === true && "w-full max-w-[320px]")
    .attr("dir", rtl === true ? "rtl" : undefined)
    .children(
      frame(
        h,
        Row(h, {
          gap,
          align,
          justify,
          grow,
          children: grow === "last" ? [button, words] : [words, button],
        }),
      ),
    );
};

export const RowExample = Html.component({
  name: "RowExample",
  props: rowExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { Pressed: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) =>
    h.div
      .class("box-border grid min-w-0 grid-cols-1 gap-3")
      .children(
        sample(h, h.props, Message.Pressed()),
        h.output.class("text-caption text-muted").children(`Presses: ${presses}`),
      ),
});

const name = "Sheet-pan chicken and greens";

const bin = { text: "Bin night", control: "Done" } as const;

const collection = { ...bin, detail: "Before 7 AM" } as const;

export const rowGapExample = (gap: Gap) => ({ props: { ...bin, gap } }) as const;

export const rowExamples = {
  plain: { props: bin },
  first: { props: { text: name, control: "Edit", grow: "first" } },
  last: { props: { text: name, control: "Edit", grow: "last" } },
  narrow: { props: { text: name, control: "Remove from this week", grow: "first", narrow: true } },
  longFirst: { props: { text: unbroken, control: "Remove", grow: "first", narrow: true } },
  longLast: { props: { text: unbroken, control: "Remove", grow: "last", narrow: true } },
  longControl: {
    props: { text: "Tacos", control: unbroken, grow: "first", narrow: true },
  },
  longPlain: { props: { text: unbroken, control: "Done", narrow: true } },
  rtl: { props: { text: name, control: "Edit", grow: "first", narrow: true, rtl: true } },
  center: { props: collection },
  top: { props: { ...collection, align: "start" } },
  baseline: { props: { ...collection, align: "baseline" } },
  between: { props: { ...bin, justify: "between" } },
  end: { props: { ...bin, justify: "end" } },
} as const;

export const RowCases = Case.make(RowExample, rowExamples);

export const RowShowcase = Html.component({
  name: "RowShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ presses: 0 }),
  update: { Pressed: ($) => $.evolve({ presses: $.model.presses + 1 }) },
  view: (h, { presses }) => {
    const example = (title: string, key: keyof typeof rowExamples) =>
      cell(title, sample(h, rowExamples[key].props, Message.Pressed()));

    const cell = (title: string, content: View.Input<typeof Message.Type, never>) =>
      h.div
        .key(title)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(h.p.class("m-0 text-caption font-semibold text-ink").children(title), content);

    const group = (title: string, ...examples: ReadonlyArray<ReturnType<typeof cell>>) =>
      h.section
        .class("grid min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 3, children: [title] }),
          h.div
            .class("grid min-w-0 grid-cols-1 items-start gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3")
            .children(...examples),
        );

    const gapExample = (gap: Gap) =>
      cell(
        `${gap} · ${gapPixels[gap]}px`,
        frame(h, Row(h, { gap, children: [tile(h, "Hours"), tile(h, "Minutes")] })),
      );

    return h.div
      .class("@container mx-auto grid w-full max-w-6xl min-w-0 grid-cols-1 gap-6")
      .children(
        group(
          "Alignment",
          example("Center", "center"),
          example("Start", "top"),
          example("Baseline", "baseline"),
        ),
        group(
          "Justification",
          example("Start", "plain"),
          example("Between", "between"),
          example("End", "end"),
        ),
        group(
          "Growing content",
          example("Grow first", "first"),
          example("Grow last", "last"),
          example("Wrap to another line", "narrow"),
          cell(
            "After an avatar",
            frame(
              h,
              Row(h, {
                grow: "last",
                children: [
                  Avatar(h, { name: "Jules Park", color: "#3b7dd8" }),
                  tile(h, "Jules takes the recycling out"),
                ],
              }),
            ),
          ),
          example("Unbroken text", "longFirst"),
          example("Right to left", "rtl"),
        ),
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, children: ["Grouped controls"] }),
            GroupedControls(h, { props: {} }),
          ),
        group("Gap scale", ...gaps.map(gapExample)),
        h.output
          .class("text-caption text-muted", presses === 0 && "sr-only")
          .children(`Presses: ${presses}`),
      );
  },
});

export const RowShowcaseCases = Case.make(RowShowcase, { all: {} });

/** Where `WordsExample` puts its words. */
export const wordPlaces = [
  "alone",
  "firstText",
  "lastText",
  "firstStack",
  "lastStack",
  "firstField",
  "gridCell",
  "cardText",
  "cardHeading",
  "dialogText",
  "dialogHeading",
  "pageRow",
  "pageColumn",
  "wrappedRow",
  "wrappedGrid",
  "boardAvatar",
  "boardCheckbox",
] as const;

const wordsProps = Schema.Struct({
  place: Schema.Literals(wordPlaces),
  long: Schema.optional(Schema.Boolean),
});

const WordsMessage = UiSchema.TaggedEnum({
  Pressed: {},
  Toggled: {},
  Typed: { value: Schema.String },
});

/** Words in each place a long or ordinary one can push a layout apart. */
export const WordsExample = Html.component({
  name: "WordsExample",
  props: wordsProps,
  model: Schema.Struct({ value: Schema.String }),
  message: WordsMessage,
}).make({
  init: () => ({ value: "" }),
  update: {
    Pressed: ($) => $.model,
    Toggled: ($) => $.model,
    Typed: ($, { value }) => $.evolve({ value }),
  },
  view: (h, { value }) => {
    const { long, place } = h.props;
    const words = long === true ? unbroken : "Put the Christmas decorations away";
    const text = () => Text(h, { children: [words] });
    const heading = () => Heading(h, { level: 3, children: [words] });

    const stack = () =>
      Stack(h, {
        gap: "xsmall",
        children: [
          text(),
          Text(h, { size: "caption", tone: "muted", children: ["Every Tuesday"] }),
        ],
      });

    const lead = () => Avatar(h, { name: "Jules Park", color: "#3b7dd8" });
    const edit = () => Button(h, { label: "Edit", onPress: WordsMessage.Pressed() });

    const tick = () =>
      Checkbox(h, { label: "Done", checked: false, onToggle: () => WordsMessage.Toggled() });

    const boardCard = (first: ReturnType<typeof tick>) =>
      h.div
        .class("fd-piece-board-card")
        .children(Card(h, { children: [Row(h, { grow: "last", children: [first, text()] })] }));

    const places = {
      alone: text,
      firstText: () => Row(h, { grow: "first", children: [text(), edit()] }),
      lastText: () => Row(h, { grow: "last", children: [lead(), text()] }),
      firstStack: () => Row(h, { grow: "first", children: [stack(), edit()] }),
      lastStack: () => Row(h, { grow: "last", children: [lead(), stack()] }),
      firstField: () =>
        Row(h, {
          grow: "first",
          align: "start",
          children: [
            Field(h, {
              key: "item",
              label: long === true ? words : "Add an item",
              control: (field) =>
                Input(h, {
                  field,
                  value,
                  onInput: (value) => WordsMessage.Typed({ value }),
                }),
            }),
            edit(),
          ],
        }),
      gridCell: () => Grid(h, { minColumn: "narrow", children: [text(), text()] }),
      cardText: () => Card(h, { children: [text()] }),
      cardHeading: () => Card(h, { children: [heading()] }),
      dialogText: () =>
        Dialog(h, {
          open: true,
          title: "Chore",
          onClose: WordsMessage.Pressed(),
          actions: (close) => [Button(h, { label: "Close", part: close })],
          children: [text()],
        }),
      dialogHeading: () =>
        Dialog(h, {
          open: true,
          title: "Chore",
          onClose: WordsMessage.Pressed(),
          actions: (close) => [Button(h, { label: "Close", part: close })],
          children: [heading()],
        }),
      pageRow: () => h.div.class("fd-piece-page-row").children(text()),
      pageColumn: () => h.div.class("fd-piece-page-column").children(text(), heading()),
      wrappedRow: () => h.div.class("fd-piece-page-row").children(h.div(text())),
      wrappedGrid: () => h.div.class("fd-piece-page-grid").children(h.div(text())),
      boardAvatar: () => boardCard(lead()),
      boardCheckbox: () => boardCard(tick()),
    };

    return h.div.class("fd-piece-example").children(frame(h, places[place]()));
  },
});

export const WordsCases = Case.make(
  WordsExample,
  Object.fromEntries(
    wordPlaces.flatMap((place) => [
      [place, { props: { place } }],
      [`${place}Long`, { props: { place, long: true } }],
    ]),
  ),
);

export const showcase: Showcase = { group: "Layout", name: "Row", component: RowShowcase };
