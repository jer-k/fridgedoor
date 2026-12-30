import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Progress } from "../../../src/components/ui/progress.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedAdd: {},
});

const model = Schema.Struct({ added: Schema.Int });

const init = () => ({ added: 0 });

const goal = 10;

const starsSaved = (added: number) => Math.min(4 + added * 2, goal);

const constrained = "grid w-full max-w-80 min-w-0 grid-cols-1 gap-4";

export const ProgressExample = Html.component({
  name: "ProgressExample",
  props: Schema.Struct({
    label: Schema.optional(Schema.String),
    value: Schema.optional(Schema.Finite),
    max: Schema.optional(Schema.Finite),
    valueText: Schema.optional(Schema.String),
    labelHidden: Schema.optional(Schema.Boolean),
    valueHidden: Schema.optional(Schema.Boolean),
    step: Schema.optional(Schema.Finite),
    narrow: Schema.optional(Schema.Boolean),
    rightToLeft: Schema.optional(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAdd: ($) => $.evolve({ added: $.model.added + 1 }),
  },
  view: (h, { added }) => {
    if (h.props.gallery === true) return progressGallery(h, added);

    const {
      label = "Chores done",
      value = 0,
      max,
      valueText,
      labelHidden,
      valueHidden,
      step,
    } = h.props;

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-5 p-4")
      .attr("dir", h.props.rightToLeft === true ? "rtl" : "ltr")
      .children(
        h.div.class(h.props.narrow === true ? constrained : "grid min-w-0 grid-cols-1").children(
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

export const progressExamples = {
  gallery: { props: { gallery: true } },
  empty: { props: { label: "Chores done", value: 0, max: 5, valueText: "0 of 5" } },
  partly: { props: { label: "Chores done", value: 3, max: 5, valueText: "3 of 5" } },
  nearly: { props: { label: "Chores done", value: 19, max: 20, valueText: "19 of 20" } },
  complete: { props: { label: "Chores done", value: 5, max: 5, valueText: "5 of 5" } },
  tiny: { props: { label: "Stars saved", value: 1, max: 2000, valueText: "1 of 2,000" } },
  percentage: { props: { label: "Groceries in the basket", value: 40 } },
  hidden: {
    props: { label: "Chores done", value: 3, max: 5, valueText: "3 of 5", labelHidden: true },
  },
  valueHidden: {
    props: { label: "Chores done", value: 3, max: 5, valueText: "3 of 5", valueHidden: true },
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
      valueText: "١ من ٤",
      rightToLeft: true,
    },
  },
} as const;

export const ProgressCases = Case.make(ProgressExample, progressExamples);

const progressGallery = (h: Html.H<typeof Message.Type>, added: number) => {
  const example = (key: Exclude<keyof typeof progressExamples, "gallery" | "press">) =>
    Progress(h, { key, ...progressExamples[key].props });

  const saved = starsSaved(added);

  const group = (title: string, ...items: ReadonlyArray<View.Input<typeof Message.Type>>) =>
    h.article
      .key(title)
      .class(
        "grid min-w-0 grid-cols-1 content-start gap-4 rounded-card border border-line bg-surface p-card-padding",
      )
      .children(
        h.p.class("m-0 font-sans text-body font-semibold text-ink wrap-anywhere").children(title),
        ...items,
      );

  return h.div
    .class(
      "mx-auto grid w-full max-w-7xl min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20em),1fr))] gap-5 text-body",
    )
    .children(
      group(
        "Empty to complete",
        ...(["empty", "tiny", "partly", "nearly", "complete"] as const).map(example),
      ),
      group(
        "Hidden captions",
        example("hidden"),
        example("valueHidden"),
        h.div
          .class("grid min-w-0 grid-cols-1 gap-1")
          .children(
            h.div
              .class("flex flex-wrap justify-between gap-3 text-caption")
              .children(
                h.span.class("text-ink").children("Reward goal"),
                h.span.class("text-muted tabular-nums").children("5 of 5"),
              ),
            example("reached"),
          ),
      ),
      group("Long labels", example("long"), example("unbroken")),
      group(
        "Interactive goal",
        Progress(h, {
          key: "press",
          label: "Stars toward the zoo trip",
          value: saved,
          max: goal,
          valueText: `${saved} of ${goal}`,
        }),
        h.div.children(
          Button(h, { label: "Add stars", icon: plus, onPress: Message.PressedAdd() }),
        ),
      ),
      group("Percentage", example("percentage")),
      group("Right to left", h.div.attr("dir", "rtl").children(example("rightToLeft"))),
    );
};

export const ProgressShowcase = Html.component({
  name: "ProgressShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAdd: ($) => $.evolve({ added: $.model.added + 1 }),
  },
  view: (h, { added }) => progressGallery(h, added),
});

export const showcase: Showcase = {
  group: "Feedback",
  name: "Progress",
  component: ProgressShowcase,
};
