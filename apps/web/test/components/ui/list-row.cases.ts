import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Badge, type BadgeTone } from "../../../src/components/ui/badge.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Icon } from "../../../src/components/ui/icon.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  OpenedChore: { id: Schema.String },
  ToggledChore: { id: Schema.String },
  MovedChore: { id: Schema.String },
});

const model = Schema.Struct({
  sent: Schema.Array(Schema.String),
  done: Schema.Array(Schema.String),
});

const init = () => ({ sent: [], done: ["bag", "cat", "unbroken"] });

type State = typeof model.Type;

const scenarios = ["plain", "adorned", "pressable", "single", "long", "wide", "tonight"] as const;

/** The situations a list row is drawn in. */
export const listScenarios: ReadonlyArray<(typeof scenarios)[number]> = scenarios;

const checkbox = (h: Html.H<typeof Message.Type>, id: string, name: string, state: State) =>
  Checkbox(h, {
    key: id,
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
          trailing: state.done.includes("long") ? badge(h, "Done") : badge(h, "Late", "warning"),
          onPress: open("long"),
        }),
        ListRow(h, {
          key: "unbroken",
          title: "Supercalifragilisticexpialidocioushouseholdchorename",
          detail: "https://calendar.example.test/feeds/averyveryverylongunbrokenfeedaddress.ics",
          leading: checkbox(h, "unbroken", "Unbroken chore", state),
          trailing: state.done.includes("unbroken") ? badge(h, "Done") : undefined,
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
          key: "cat",
          title: "Feed the cat",
          detail: "Kit · Evening",
          leading: checkbox(h, "cat", "Feed the cat", state),
          trailing: state.done.includes("cat") ? badge(h, "Done") : undefined,
        }),
        ListRow(h, {
          key: "dishes",
          title: "Wash the dishes",
          detail: "Alex · Evening",
          leading: checkbox(h, "dishes", "Wash the dishes", state),
          trailing: state.done.includes("dishes") ? badge(h, "Done") : badge(h, "Late", "warning"),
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
    .class(
      narrow
        ? "box-border w-full max-w-[320px] min-w-0"
        : "box-border w-full max-w-[30rem] min-w-0",
    )
    .children(
      Card(h, {
        children: [
          scenario === "tonight" && Heading(h, { level: 3, children: ["Tonight"] }),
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
      .class("grid min-w-0 grid-cols-1 gap-5")
      .children(
        card(h, h.props.scenario, state, h.props.narrow === true),
        h.output(state.sent.length === 0 ? "" : `Sent: ${state.sent.join(", ")}`),
      ),
});

export const listRowExamples = {
  plain: { props: { scenario: "plain" } },
  adorned: { props: { scenario: "adorned" } },
  pressable: { props: { scenario: "pressable" } },
  single: { props: { scenario: "single" } },
  long: { props: { scenario: "long", narrow: true } },
  wide: { props: { scenario: "wide", narrow: true } },
  tonight: { props: { scenario: "tonight", narrow: true } },
} as const;

export const ListRowCases = Case.make(ListRowExample, listRowExamples);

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
    h.div
      .class("mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6")
      .children(
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, size: "subtitle", children: ["Everyday rows"] }),
            h.div
              .class(
                "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] items-start gap-5",
              )
              .children(
                card(h, "plain", state, false),
                card(h, "adorned", state, false),
                card(h, "pressable", state, false),
                card(h, "single", state, false),
              ),
          ),
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 3, size: "subtitle", children: ["Narrow layouts"] }),
            h.div
              .class(
                "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-5",
              )
              .children(
                card(h, "long", state, true),
                card(h, "wide", state, true),
                card(h, "tonight", state, true),
              ),
          ),
        h.output(state.sent.length === 0 ? "" : `Sent: ${state.sent.join(", ")}`),
      ),
});

export const showcase: Showcase = { group: "Layout", name: "List row", component: ListRowShowcase };
