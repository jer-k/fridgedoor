import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Stat, type StatOptions } from "../../../src/components/ui/stat.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./stat.cases.css";

const model = Schema.Struct({});

const message = UiSchema.TaggedEnum({});

const Item = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  detail: Schema.optional(Schema.String),
});

const cards = <M>(h: Html.H<M>, items: ReadonlyArray<StatOptions>) =>
  h.div
    .class("fd-stat-cards")
    .children(items.map((item) => Card(h, { children: [Stat(h, item)] })));

export const StatExample = Html.component({
  name: "StatExample",
  props: Schema.Struct({
    items: Schema.Array(Item),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div
          .class(h.props.narrow === true && "fd-showcase-narrow fd-stat-narrow")
          .children(cards(h, h.props.items)),
      ),
});

const stars = { value: "12", label: "Stars" };

const goal = { ...stars, detail: "8 to go for movie night" };

const money = { value: "$12.50", label: "Allowance owed", detail: "Weekly rate $5.00" };

const fraction = { value: "3 of 5", label: "Chores done today" };

const row = [
  goal,
  { value: "3", label: "Days until the school play", detail: "Friday" },
  { value: "5 days", label: "Chore streak", detail: "Best so far is 14 days, set in October" },
];

const huge = { value: "$1,234,567,890,123.45", label: "Allowance owed" };

const long = {
  value: "72°",
  label: "Temperature in the upstairs bedroom that faces the garden and the neighbors’ garage",
  detail: "Warmer than usual for the time of year, so the window is open until bedtime",
};

const unbroken = {
  value: "Supercalifragilisticexpialidocious",
  label: "Supercalifragilisticexpialidocioushousehold",
  detail: "Supercalifragilisticexpialidociousmovienight",
};

/** Stat props for the workbench, the story and tests. */
export const statExamples = {
  plain: { props: { items: [stars] } },
  detail: { props: { items: [goal] } },
  money: { props: { items: [money] } },
  fraction: { props: { items: [fraction] } },
  row: { props: { items: row } },
  huge: { props: { items: [huge], narrow: true } },
  long: { props: { items: [long], narrow: true } },
  unbroken: { props: { items: [unbroken], narrow: true } },
} as const;

/** Stat variants as cases. */
export const StatCases = Case.make(StatExample, statExamples);

/** Every form of Stat, for the library overview. */
export const StatShowcase = Html.component({
  name: "StatShowcase",
  model,
  message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(h, "Value and label", Stat(h, stars)),
        ShowcaseRow(h, "With a detail", Stat(h, goal)),
        ShowcaseRow(h, "Money and a fraction", Stat(h, money), Stat(h, fraction)),
        ShowcaseRow(h, "Three in a row, in boxes", cards(h, row)),
        ShowcaseRow(
          h,
          "A very long number and long and unbroken text in 320px",
          h.div
            .class("fd-showcase-narrow", "fd-stat-narrow")
            .children(Stat(h, huge), Stat(h, long), Stat(h, unbroken)),
        ),
      ),
});

/** Stat's entry in the library overview. */
export const showcase: Showcase = { group: "Display", name: "Stat", component: StatShowcase };
