import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { chevronLeft } from "../../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import { Toolbar } from "../../../src/components/ui/toolbar.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedControl: { name: Schema.String },
  PickedView: { view: Schema.String },
});

type Msg = typeof Message.Type;

const model = Schema.Struct({ pressed: Schema.String, view: Schema.String });

const init = () => ({ pressed: "nothing", view: "Week" });

const views = ["Day", "Week", "Month"].map((value) => ({ value, label: value }));

const press = (name: string) => Message.PressedControl({ name });

const viewSwitch = (h: Html.H<Msg>, key: string, value: string) =>
  SegmentedControl(h, {
    key,
    label: "View",
    value,
    options: views,
    onSelect: (view) => Message.PickedView({ view }),
  });

const textButton = (h: Html.H<Msg>, label: string) =>
  Button(h, { key: label, label, onPress: press(label) });

const stepButtons = (h: Html.H<Msg>, rtl = false) => [
  Button(h, {
    key: "previous",
    label: "Previous",
    icon: rtl ? chevronRight : chevronLeft,
    onPress: press("Previous"),
  }),
  textButton(h, "Today"),
  Button(h, {
    key: "next",
    label: "Next",
    trailingIcon: rtl ? chevronLeft : chevronRight,
    onPress: press("Next"),
  }),
];

const addButton = (h: Html.H<Msg>) =>
  Button(h, {
    key: "add",
    label: "Add event",
    variant: "primary",
    icon: plus,
    onPress: press("Add event"),
  });

export const toolbarExampleProps = Schema.Struct({
  label: Schema.String,
  start: Schema.Array(Schema.String),
  end: Schema.Array(Schema.String),
  steps: Schema.optional(Schema.Boolean),
  viewSwitch: Schema.optional(Schema.Boolean),
  canAdd: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
  embedded: Schema.optional(Schema.Boolean),
});

export const ToolbarExample = Html.component({
  name: "ToolbarExample",
  props: toolbarExampleProps,
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedControl: ($, { name }) => $.evolve({ pressed: name }),
    PickedView: ($, { view }) => $.evolve({ view }),
  },
  view: (h, { pressed, view }) => {
    const { canAdd, embedded, end, label, narrow, rtl, start, steps } = h.props;

    return h.div
      .class(
        "grid min-w-0 grid-cols-1 gap-3 font-sans text-body font-normal text-ink",
        embedded !== true && "p-4",
      )
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(
        h.div
          .class(
            "min-w-0",
            narrow === true &&
              "box-border w-full max-w-[322px] border border-dashed border-control",
          )
          .children(
            Toolbar(h, {
              label,
              start: [
                ...(steps === true ? stepButtons(h, rtl) : []),
                ...start.map((name) => textButton(h, name)),
              ],
              end: [
                h.props.viewSwitch === true && viewSwitch(h, "example-view", view),
                ...end.map((name) => textButton(h, name)),
                canAdd === true && addButton(h),
              ],
            }),
          ),
        h.output.class("text-caption text-muted").children(`Pressed: ${pressed}. View: ${view}.`),
      );
  },
});

const calendar = { label: "Calendar view", start: [], end: [], steps: true };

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
  rtl: {
    props: {
      ...calendar,
      viewSwitch: true,
      canAdd: true,
      rtl: true,
    },
  },
} as const;

export const ToolbarCases = Case.make(ToolbarExample, toolbarExamples);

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
  view: (h, { pressed, view }) => {
    const example = (
      label: string,
      content: View.Input<Msg, never>,
      options: { readonly narrow?: boolean; readonly rtl?: boolean } = {},
    ) =>
      h.div
        .key(label)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .attr("dir", options.rtl === true ? "rtl" : undefined)
        .children(
          h.p.class("m-0 text-caption text-muted").children(label),
          h.div
            .class(
              "min-w-0",
              options.narrow === true &&
                "box-border w-full max-w-[322px] border border-dashed border-control",
            )
            .children(content),
        );

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        h.section.class("grid min-w-0 grid-cols-1 gap-3").children(
          Heading(h, { level: 3, children: ["Control groups"] }),
          h.div.class("grid min-w-0 grid-cols-1 items-start gap-4").children(
            example(
              "Start and end",
              Toolbar(h, {
                label: "Calendar view",
                start: stepButtons(h),
                end: [viewSwitch(h, "wide-view", view), addButton(h)],
              }),
            ),
            example("Start only", Toolbar(h, { label: "Week", start: stepButtons(h) })),
            example(
              "End only, with Add left out",
              Toolbar(h, {
                label: "Meals",
                start: [],
                end: [textButton(h, "Templates"), false],
              }),
            ),
            example(
              "Right to left",
              Toolbar(h, {
                label: "Calendar view, right to left",
                start: stepButtons(h, true),
                end: [viewSwitch(h, "rtl-view", view), addButton(h)],
              }),
              { rtl: true },
            ),
          ),
        ),
        h.section.class("grid min-w-0 grid-cols-1 gap-3").children(
          Heading(h, { level: 3, children: ["Wrapping at 320px"] }),
          h.div
            .class("grid min-w-0 grid-cols-1 items-start gap-4 @3xl:grid-cols-2 @5xl:grid-cols-3")
            .children(
              example(
                "End group moves below",
                Toolbar(h, {
                  label: "Narrow calendar view",
                  start: stepButtons(h),
                  end: [viewSwitch(h, "narrow-view", view), addButton(h)],
                }),
                { narrow: true },
              ),
              example(
                "Many controls",
                Toolbar(h, {
                  label: "Household lists",
                  start: toolbarExamples.many.props.start.map((name) => textButton(h, name)),
                  end: toolbarExamples.many.props.end.map((name) => textButton(h, name)),
                }),
                { narrow: true },
              ),
              example(
                "Long and unbroken labels",
                Toolbar(h, {
                  label: "Task filters",
                  start: toolbarExamples.long.props.start.map((name) => textButton(h, name)),
                  end: toolbarExamples.long.props.end.map((name) => textButton(h, name)),
                }),
                { narrow: true },
              ),
            ),
        ),
        h.output.class("text-caption text-muted").children(`Pressed: ${pressed}. View: ${view}.`),
      );
  },
});

export const showcase: Showcase = { group: "Layout", name: "Toolbar", component: ToolbarShowcase };
