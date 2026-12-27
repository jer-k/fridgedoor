import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Progress } from "../../../src/components/ui/progress.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedAdd: {},
});

const model = Schema.Struct({ added: Schema.Int });

const init = () => ({ added: 0 });

const goal = 10;

const starsSaved = (added: number) => Math.min(4 + added * 2, goal);

export const ProgressExample = Html.component({
  name: "ProgressExample",
  props: Schema.Struct({
    label: Schema.String,
    value: Schema.Finite,
    max: Schema.optional(Schema.Finite),
    valueText: Schema.optional(Schema.String),
    labelHidden: Schema.optional(Schema.Boolean),
    valueHidden: Schema.optional(Schema.Boolean),
    step: Schema.optional(Schema.Finite),
    narrow: Schema.optional(Schema.Boolean),
    rightToLeft: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAdd: ($) => $.evolve({ added: $.model.added + 1 }),
  },
  view: (h, { added }) => {
    const { label, value, max, valueText, labelHidden, valueHidden, step } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .attr("dir", h.props.rightToLeft === true ? "rtl" : "ltr")
      .children(
        h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          Progress(h, {
            key: "example",
            label,
            value: value + added * (step ?? 0),
            max,
            valueText,
            labelHidden,
            valueHidden,
          }),
        ),
        step !== undefined &&
          h.div.children(Button(h, { label: "Add", icon: plus, onPress: Message.PressedAdd() })),
      );
  },
});

/** Progress props for the workbench, the story and tests. */
export const progressExamples = {
  empty: { props: { label: "Chores done", value: 0, max: 5, valueText: "0 of 5" } },
  partly: { props: { label: "Chores done", value: 3, max: 5, valueText: "3 of 5" } },
  nearly: { props: { label: "Chores done", value: 19, max: 20, valueText: "19 of 20" } },
  complete: { props: { label: "Chores done", value: 5, max: 5, valueText: "5 of 5" } },
  tiny: { props: { label: "Stars saved", value: 1, max: 2000, valueText: "1 of 2000" } },
  percentage: { props: { label: "Groceries in the basket", value: 40 } },
  hidden: {
    props: { label: "Chores done", value: 3, max: 5, valueText: "3 of 5", labelHidden: true },
  },
  reached: {
    props: {
      label: "Reward goal progress",
      value: 5,
      max: 5,
      labelHidden: true,
      valueHidden: true,
    },
  },
  press: { props: { label: "Stars toward the zoo trip", value: 0, max: 100, step: 25 } },
  long: {
    props: {
      label: "Stars Alexandria is saving toward a whole weekend at the seaside with grandparents",
      value: 1250,
      max: 2000,
      valueText: "1,250 of 2,000 stars",
      narrow: true,
    },
  },
  unbroken: {
    props: {
      label: "Supercalifragilisticexpialidocioushouseholdchores",
      value: 7,
      max: 12,
      valueText: "7 of 12 jobs done this week",
      narrow: true,
    },
  },
  rightToLeft: {
    props: {
      label: "المهام المنجزة",
      value: 1,
      max: 4,
      valueText: "1 / 4",
      rightToLeft: true,
    },
  },
} as const;

/** Progress states as cases. */
export const ProgressCases = Case.make(ProgressExample, progressExamples);

/** Every state of Progress, for the library overview. */
export const ProgressShowcase = Html.component({
  name: "ProgressShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAdd: ($) => $.evolve({ added: $.model.added + 1 }),
  },
  view: (h, { added }) => {
    const chores = (key: string, label: string, value: number, max: number) =>
      Progress(h, { key, label, value, max, valueText: `${value} of ${max}` });

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Empty to complete",
        h.div
          .class("fd-showcase-narrow")
          .children(
            chores("empty", "Chores done", 0, 5),
            chores("tiny", "Stars saved", 1, 2000),
            chores("partly", "Chores done", 3, 5),
            chores("nearly", "Chores done", 19, 20),
            chores("complete", "Chores done", 5, 5),
          ),
      ),
      ShowcaseRow(
        h,
        "Percentage, hidden label and reached goal",
        h.div.class("fd-showcase-narrow").children(
          Progress(h, { key: "percentage", label: "Groceries in the basket", value: 40 }),
          Progress(h, {
            key: "hidden",
            label: "Chores done",
            value: 3,
            max: 5,
            valueText: "3 of 5",
            labelHidden: true,
          }),
          Progress(h, { key: "reached", ...progressExamples.reached.props }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken labels in 320px",
        h.div.class("fd-showcase-narrow").children(
          Progress(h, {
            key: "long",
            label:
              "Stars Alexandria is saving toward a whole weekend at the seaside with grandparents",
            value: 1250,
            max: 2000,
            valueText: "1,250 of 2,000 stars",
          }),
          Progress(h, {
            key: "unbroken",
            label: "Supercalifragilisticexpialidocioushouseholdchores",
            value: 7,
            max: 12,
            valueText: "7 of 12 jobs done this week",
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Changes with a press",
        h.div
          .class("fd-showcase-narrow")
          .children(
            chores("press", "Stars toward the zoo trip", starsSaved(added), goal),
            Button(h, { label: "Add stars", icon: plus, onPress: Message.PressedAdd() }),
          ),
      ),
    );
  },
});

/** Progress's entry in the library overview. */
export const showcase: Showcase = {
  group: "Feedback",
  name: "Progress",
  component: ProgressShowcase,
};
