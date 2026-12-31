import { Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DashboardGrid } from "#components/dashboard-grid";
import { Card } from "#components/ui/card";
import { Field } from "#components/ui/field";
import { List, ListRow } from "#components/ui/list-row";
import { Stack } from "#components/ui/stack";
import { Switch } from "#components/ui/switch";
import { Text } from "#components/ui/text";

export const dashboardGridExampleProps = Schema.Struct({
  width: Schema.Literals(["responsive", "narrow"]),
  showMealPlan: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({ ToggledMealPlan: { checked: Schema.Boolean } });

const DinnerWidget = Html.component({
  name: "DashboardGridDinnerWidget",
  props: Schema.Struct({ visible: Schema.Boolean }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.props.visible
      ? Card(h, {
          title: "Dinner",
          children: [Text(h, { children: ["Lemon chicken with roasted vegetables"] })],
        })
      : View.text(""),
});

const calendar = [
  { title: "School pickup", time: "3:15 PM", dateTime: "15:15" },
  { title: "Swim practice", time: "4:30 PM", dateTime: "16:30" },
];

export const TodayGridExample = Html.component({
  name: "TodayGridExample",
  props: dashboardGridExampleProps,
  model: Schema.Boolean,
  message: Message,
}).make({
  init: ({ props }) => props.showMealPlan,
  update: { ToggledMealPlan: (_, { checked }) => checked },
  view: (h, showMealPlan) =>
    h.div
      .class("mx-auto w-full min-w-0")
      .class(h.props.width === "narrow" ? "max-w-112" : "max-w-224")
      .children(
        Stack(h, {
          children: [
            Field(h, {
              key: "show-meal-plan",
              label: "Show meal plan",
              kind: "switch",
              control: (field) =>
                Switch(h, {
                  field,
                  checked: showMealPlan,
                  onToggle: (checked) => Message.ToggledMealPlan({ checked }),
                }),
            }),
            DashboardGrid(h, [
              {
                id: "calendar",
                span: 1,
                content: Card(h, {
                  title: "Today’s calendar",
                  children: [
                    List(h, {
                      children: calendar.map(({ title, time, dateTime }) =>
                        ListRow(h, {
                          key: title,
                          title,
                          trailing: Text(h, {
                            element: h.time.attr("datetime", dateTime),
                            tone: "muted",
                            numbers: true,
                            children: [time],
                          }),
                        }),
                      ),
                    }),
                  ],
                }),
              },
              {
                id: "dinner",
                span: 1,
                content: DinnerWidget(h, { props: { visible: showMealPlan } }),
              },
              {
                id: "departure",
                span: 2,
                content: Card(h, {
                  title: "Before you leave",
                  children: [
                    Text(h, {
                      children: ["Pack swim goggles and a towel. Leave by 4:10\u00a0PM."],
                    }),
                  ],
                }),
              },
            ]),
          ],
        }),
      ),
});

export const TodayGridCases = Case.make(TodayGridExample, {
  responsive: { props: { width: "responsive", showMealPlan: true } },
  narrow: { props: { width: "narrow", showMealPlan: true } },
  "meal-plan-hidden": { props: { width: "responsive", showMealPlan: false } },
} as const);
