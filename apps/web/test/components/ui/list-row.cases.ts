import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Badge, type BadgeTone } from "../../../src/components/ui/badge.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Icon } from "../../../src/components/ui/icon.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./list-row.cases.css";

const Message = UiSchema.TaggedEnum({
  OpenedChore: { id: Schema.String },
  ToggledChore: { id: Schema.String },
  MovedChore: { id: Schema.String },
});

const model = Schema.Struct({
  sent: Schema.Array(Schema.String),
  done: Schema.Array(Schema.String),
});

const init = () => ({ sent: [], done: ["bag"] });

type State = typeof model.Type;

const scenarios = ["plain", "adorned", "pressable", "single", "long", "wide", "tonight"] as const;

/** The situations a list row is drawn in. */
export const listScenarios: ReadonlyArray<(typeof scenarios)[number]> = scenarios;

const checkbox = (
  h: Html.H<typeof Message.Type>,
  id: string,
  name: string,
  state: State,
  key = id,
) =>
  Checkbox(h, {
    key,
    label: `Done: ${name}`,
    checked: state.done.includes(id),
    onToggle: () => Message.ToggledChore({ id }),
  });

const badge = (h: Html.H<typeof Message.Type>, label: string, tone: BadgeTone = "accent") =>
  Badge(h, { label, tone });

const rows = (
  h: Html.H<typeof Message.Type>,
  scenario: (typeof scenarios)[number],
  state: State,
): ReadonlyArray<View.Element<typeof Message.Type>> => {
  const open = (id: string) => Message.OpenedChore({ id });

  switch (scenario) {
    case "plain":
      return [
        ListRow(h, { key: "mon", title: "Sheet-pan chicken", detail: "Monday · 6:00 PM" }),
        ListRow(h, { key: "tue", title: "Tacos", detail: "Tuesday · 6:30 PM" }),
        ListRow(h, { key: "wed", title: "Leftovers" }),
      ];
    case "adorned":
      return [
        ListRow(h, {
          key: "kit",
          title: "Kit",
          detail: "3 chores today",
          leading: Avatar(h, { name: "Kit", size: "small", decorative: true }),
          trailing: badge(h, "Done"),
        }),
        ListRow(h, {
          key: "dentist",
          title: "Dentist",
          detail: "Friday · 9:15 AM",
          leading: Icon(h, { icon: calendar, size: 1.5 }),
          trailing: badge(h, "Late", "warning"),
        }),
      ];
    case "pressable":
      return [
        ["bag", "Pack school bag", "Kit · Morning"],
        ["table", "Set the table", "Kit · Evening"],
      ].map(([id = "", title = "", detail = ""]) =>
        ListRow(h, {
          key: id,
          title,
          detail,
          leading: checkbox(h, id, title, state),
          trailing: Button(h, {
            label: "Move",
            accessibleLabel: `Move ${title}`,
            onPress: Message.MovedChore({ id }),
          }),
          onPress: open(id),
          id: `row-${id}`,
        }),
      );
    case "single":
      return [ListRow(h, { key: "only", title: "Household name", onPress: open("only") })];
    case "long":
      return [
        ListRow(h, {
          key: "long",
          title: "Take the recycling and the food scraps out to the kerb before the truck comes",
          detail: "Kit, Alex and Grandma Josephine · Every other Thursday evening before 8:00 PM",
          leading: checkbox(h, "long", "Take the recycling out", state),
          trailing: badge(h, "Late", "warning"),
          onPress: open("long"),
        }),
        ListRow(h, {
          key: "unbroken",
          title: "Supercalifragilisticexpialidocioushouseholdchorename",
          detail: "https://calendar.example.test/feeds/averyveryverylongunbrokenfeedaddress.ics",
          leading: checkbox(h, "unbroken", "Unbroken chore", state),
          trailing: badge(h, "Done"),
          onPress: open("unbroken"),
        }),
      ];
    case "wide":
      return [
        ListRow(h, {
          key: "plants",
          title: "Water the plants",
          detail: "Alex · Morning",
          leading: checkbox(h, "plants", "Water the plants", state),
          trailing: Button(h, {
            label: "Move to tomorrow evening",
            onPress: Message.MovedChore({ id: "plants" }),
          }),
          onPress: open("plants"),
        }),
        ListRow(h, {
          key: "bins",
          title: "Bins",
          leading: checkbox(h, "bins", "Bins", state),
          trailing: badge(h, "Waiting for a grown-up to check it"),
          onPress: open("bins"),
        }),
      ];
    case "tonight":
      return [
        ListRow(h, {
          key: "bag",
          title: "Pack school bag",
          detail: "Kit · Morning",
          leading: checkbox(h, "bag", "Pack school bag", state, "tonight-bag"),
          trailing: badge(h, "Done"),
        }),
        ListRow(h, {
          key: "table",
          title: "Set the table",
          detail: "Kit · Evening",
          leading: checkbox(h, "table", "Set the table", state, "tonight-table"),
          trailing: badge(h, "Late", "warning"),
        }),
      ];
  }
};

const card = (
  h: Html.H<typeof Message.Type>,
  scenario: (typeof scenarios)[number],
  state: State,
  narrow: boolean,
) =>
  h.div
    .key(scenario)
    .class(narrow ? "fd-list-frame fd-list-frame--narrow" : "fd-list-frame")
    .children(
      Card(h, {
        children: [
          scenario === "tonight" && h.h3.class("fd-list-heading").children("Tonight"),
          List(h, {
            label: scenario === "tonight" ? "Tonight's chores" : `${scenario} rows`,
            children: rows(h, scenario, state),
          }),
        ],
      }),
    );

const toggled = (done: ReadonlyArray<string>, id: string) =>
  done.includes(id) ? done.filter((other) => other !== id) : [...done, id];

export const ListRowExample = Html.component({
  name: "ListRowExample",
  props: Schema.Struct({
    scenario: Schema.Literals(scenarios),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    OpenedChore: ($, { id }) => $.evolve({ sent: [...$.model.sent, `open ${id}`] }),
    ToggledChore: ($, { id }) =>
      $.evolve({ sent: [...$.model.sent, `toggle ${id}`], done: toggled($.model.done, id) }),
    MovedChore: ($, { id }) => $.evolve({ sent: [...$.model.sent, `move ${id}`] }),
  },
  view: (h, state) =>
    h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        card(h, h.props.scenario, state, h.props.narrow === true),
        h.output(`Sent: ${state.sent.join(", ")}`),
      ),
});

/** List row props for the workbench, the story and tests. */
export const listRowExamples = {
  plain: { props: { scenario: "plain" } },
  adorned: { props: { scenario: "adorned" } },
  pressable: { props: { scenario: "pressable" } },
  single: { props: { scenario: "single" } },
  long: { props: { scenario: "long", narrow: true } },
  wide: { props: { scenario: "wide", narrow: true } },
  tonight: { props: { scenario: "tonight", narrow: true } },
} as const;

/** List row states as cases. */
export const ListRowCases = Case.make(ListRowExample, listRowExamples);

const titles = {
  plain: "Plain rows",
  adorned: "With leading and trailing",
  pressable: "Pressable, with a checkbox and a button",
  single: "A single row",
  long: "Long and unbroken text in 320px",
  wide: "Wide trailing content in 320px",
  tonight: "A card in 320px",
} as const;

/** Every state of List and ListRow, for the library overview. */
export const ListRowShowcase = Html.component({
  name: "ListRowShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    OpenedChore: ($, { id }) => $.evolve({ sent: [`open ${id}`] }),
    ToggledChore: ($, { id }) =>
      $.evolve({ sent: [`toggle ${id}`], done: toggled($.model.done, id) }),
    MovedChore: ($, { id }) => $.evolve({ sent: [`move ${id}`] }),
  },
  view: (h, state) =>
    h.div.class("fd-showcase").children(
      scenarios.map((scenario) =>
        ShowcaseRow(
          h,
          titles[scenario],
          card(h, scenario, state, ["long", "wide", "tonight"].includes(scenario)),
        ),
      ),
      h.output(`Sent: ${state.sent.join(", ")}`),
    ),
});

/** List row's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "List row", component: ListRowShowcase };
