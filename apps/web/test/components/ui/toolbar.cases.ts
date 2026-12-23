import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { chevronLeft } from "../../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Toolbar } from "../../../src/components/ui/toolbar.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./toolbar.cases.css";

const Message = UiSchema.TaggedEnum({
  PressedControl: { name: Schema.String },
  PickedView: { view: Schema.String },
});

type Msg = typeof Message.Type;

const model = Schema.Struct({ pressed: Schema.String, view: Schema.String });

const init = () => ({ pressed: "nothing", view: "Week" });

const views = ["Day", "Week", "Month"];

const press = (name: string) => Message.PressedControl({ name });

/** Stands in for the segmented control until the library has one. */
const viewSwitch = (h: Html.H<Msg>, name: string, view: string) =>
  h.fieldset
    .key("switch")
    .class("fd-toolbar-switch")
    .children(
      h.legend("View"),
      views.map((value) =>
        h.label.key(value).children(
          h.input
            .attrs({ type: "radio", name, value })
            .checked(value === view)
            .on("change", Message.PickedView({ view: value })),
          value,
        ),
      ),
    );

const textButton = (h: Html.H<Msg>, label: string) =>
  Button(h, { key: label, label, onPress: press(label) });

const stepButtons = (h: Html.H<Msg>) => [
  Button(h, { key: "previous", label: "Previous", icon: chevronLeft, onPress: press("Previous") }),
  textButton(h, "Today"),
  Button(h, { key: "next", label: "Next", trailingIcon: chevronRight, onPress: press("Next") }),
];

const addButton = (h: Html.H<Msg>) =>
  Button(h, {
    key: "add",
    label: "Add event",
    variant: "primary",
    icon: plus,
    onPress: press("Add event"),
  });

export const ToolbarExample = Html.component({
  name: "ToolbarExample",
  props: Schema.Struct({
    label: Schema.String,
    start: Schema.Array(Schema.String),
    end: Schema.Array(Schema.String),
    steps: Schema.optional(Schema.Boolean),
    viewSwitch: Schema.optional(Schema.Boolean),
    canAdd: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedControl: ($, { name }) => $.evolve({ pressed: name }),
    PickedView: ($, { view }) => $.evolve({ view }),
  },
  view: (h, { pressed, view }) => {
    const { label, start, end, steps, canAdd, narrow } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          Toolbar(h, {
            label,
            start: [
              ...(steps === true ? stepButtons(h) : []),
              ...start.map((name) => textButton(h, name)),
            ],
            end: [
              h.props.viewSwitch === true && viewSwitch(h, "example-view", view),
              ...end.map((name) => textButton(h, name)),
              canAdd === true && addButton(h),
            ],
          }),
        ),
        h.output(`Pressed: ${pressed}. View: ${view}.`),
      );
  },
});

const calendar = { label: "Calendar view", start: [], end: [], steps: true };

/** Toolbar props for the workbench, the story and tests. */
export const toolbarExamples = {
  startOnly: { props: calendar },
  startAndEnd: { props: { ...calendar, viewSwitch: true, canAdd: true } },
  endOnly: { props: { label: "Meals", start: [], end: ["Templates"], canAdd: true } },
  withoutAdd: { props: { ...calendar, viewSwitch: true, canAdd: false } },
  narrow: { props: { ...calendar, viewSwitch: true, canAdd: true, narrow: true } },
  many: {
    props: {
      label: "Household lists",
      start: ["Groceries", "Hardware", "Pharmacy", "Camping", "School", "Garden", "Birthdays"],
      end: ["Templates", "New list"],
      narrow: true,
    },
  },
  long: {
    props: {
      label: "Task filters",
      start: ["Everyone in the household including the grandparents"],
      end: [
        "Show the chores we already finished this week",
        "Supercalifragilisticexpialidocioushousehold",
      ],
      narrow: true,
    },
  },
} as const;

/** Toolbar states as cases. */
export const ToolbarCases = Case.make(ToolbarExample, toolbarExamples);

/** Every state of Toolbar, for the library overview. */
export const ToolbarShowcase = Html.component({
  name: "ToolbarShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedControl: ($, { name }) => $.evolve({ pressed: name }),
    PickedView: ($, { view }) => $.evolve({ view }),
  },
  view: (h, { pressed, view }) =>
    h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Start only", Toolbar(h, { label: "Week", start: stepButtons(h) })),
      ShowcaseRow(
        h,
        "Start and end",
        Toolbar(h, {
          label: "Calendar view",
          start: stepButtons(h),
          end: [viewSwitch(h, "wide-view", view), addButton(h)],
        }),
      ),
      ShowcaseRow(
        h,
        "End only, with Add left out",
        Toolbar(h, { label: "Meals", start: [], end: [textButton(h, "Templates"), false] }),
      ),
      ShowcaseRow(
        h,
        "End moves below in 320px",
        h.div.class("fd-showcase-narrow").children(
          Toolbar(h, {
            label: "Narrow calendar view",
            start: stepButtons(h),
            end: [viewSwitch(h, "narrow-view", view), addButton(h)],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Many controls in 320px",
        h.div.class("fd-showcase-narrow").children(
          Toolbar(h, {
            label: "Household lists",
            start: toolbarExamples.many.props.start.map((name) => textButton(h, name)),
            end: toolbarExamples.many.props.end.map((name) => textButton(h, name)),
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken labels in 320px",
        h.div.class("fd-showcase-narrow").children(
          Toolbar(h, {
            label: "Task filters",
            start: toolbarExamples.long.props.start.map((name) => textButton(h, name)),
            end: toolbarExamples.long.props.end.map((name) => textButton(h, name)),
          }),
        ),
      ),
      h.output(`Pressed: ${pressed}. View: ${view}.`),
    ),
});

/** Toolbar's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Toolbar", component: ToolbarShowcase };
