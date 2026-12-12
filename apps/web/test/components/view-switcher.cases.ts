import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { CalendarView, ViewSwitcher } from "../../src/components/view-switcher.ts";

const ExampleMessage = UiSchema.TaggedEnum({ PickedView: { view: CalendarView } });

export const ViewSwitcherExampleEvents = UiSchema.TaggedEnum({ Picked: { view: CalendarView } });

/** A synthetic calendar owner that can accept a pick or keep its current view. */
export const ViewSwitcherExample = Html.component({
  name: "ViewSwitcherExample",
  props: Schema.Struct({
    initialView: CalendarView,
    direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
    density: Schema.optional(Schema.Literal("wall")),
    label: Schema.optional(Schema.String),
    holdSelection: Schema.optional(Schema.Boolean),
  }),
  model: Schema.NullOr(CalendarView),
  message: ExampleMessage,
  events: ViewSwitcherExampleEvents,
}).make({
  init: () => null,
  update: {
    PickedView: ($, { view }) =>
      $.set($.props.holdSelection ? $.model : view).emit(
        ViewSwitcherExampleEvents.Picked({ view }),
      ),
  },
  view: (h, view) =>
    h.div.attrs({ dir: h.props.direction, "data-density": h.props.density }).children(
      ViewSwitcher(h, {
        key: "calendar",
        value: view ?? h.props.initialView,
        label: h.props.label,
        onPick: (view) => ExampleMessage.PickedView({ view }),
      }),
    ),
});

/** Starting selections and environments used by the workbench and Storybook. */
export const ViewSwitcherCases = Case.make(ViewSwitcherExample, {
  standard: { props: { initialView: "week" } },
  wall: { props: { initialView: "month", density: "wall" } },
  rtl: { props: { initialView: "agenda", direction: "rtl" } },
  held: { props: { initialView: "day", holdSelection: true, label: "Household calendar view" } },
} as const);
