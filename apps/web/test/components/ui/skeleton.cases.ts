/* oxlint-disable anti-slop/no-shape-in-symbol-names -- `shape` is Skeleton's public option name */
import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Skeleton, type SkeletonKind } from "../../../src/components/ui/skeleton.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./skeleton.cases.css";

const Message = UiSchema.TaggedEnum({ PressedSwap: {} });

const model = Schema.Struct({ loaded: Schema.Boolean });

const init = () => ({ loaded: false });

const chores = [
  { title: "Pack school bag", detail: "Kit · Morning" },
  { title: "Set the table", detail: "Kit · Evening" },
  { title: "Water the herbs", detail: "Sam · Any time" },
];

const sentences = ["Bins go out tonight.", "Recycling too.", "Back by six."];

const skeleton = <M>(h: Html.H<M>, shape: SkeletonKind, label: string, count?: number) =>
  shape === "block" ? Skeleton(h, { label, shape }) : Skeleton(h, { label, shape, count });

const content = <M>(h: Html.H<M>, shape: SkeletonKind) => {
  if (shape === "block") return h.div.class("fd-skeleton-picture").children("Sheet-pan chicken");

  if (shape === "text") {
    return h.div.children(
      sentences.map((sentence) => h.p.key(sentence).class("fd-skeleton-line").children(sentence)),
    );
  }

  return h.div.children(
    chores.map(({ title, detail }) =>
      h.div
        .key(title)
        .class("fd-skeleton-row")
        .children(
          h.span.class("fd-skeleton-mark"),
          h.div.children(
            h.p.class("fd-skeleton-line").children(title),
            h.p.class("fd-skeleton-detail").children(detail),
          ),
        ),
    ),
  );
};

const swapExample = <M>(
  h: Html.H<M>,
  shape: SkeletonKind,
  loaded: boolean,
  onPress: M,
): View.Input<M, never> => [
  Button(h, { key: "swap", label: loaded ? "Load again" : "Finish loading", onPress }),
  h.div
    .key(`content-${shape}`)
    .class("fd-skeleton-swap")
    .attr("data-testid", `swap-${shape}`)
    .children(loaded ? content(h, shape) : skeleton(h, shape, "Loading chores")),
];

export const SkeletonExample = Html.component({
  name: "SkeletonExample",
  props: Schema.Struct({
    label: Schema.String,
    shape: Schema.Literals(["text", "rows", "block"]),
    count: Schema.optional(Schema.Int),
    card: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
    swaps: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: { PressedSwap: ($) => $.evolve({ loaded: !$.model.loaded }) },
  view: (h, { loaded }) => {
    const { label, shape, count } = h.props;

    return h.div.class("fd-skeleton-case").children(
      h.div
        .class(h.props.narrow === true && "fd-skeleton-narrow")
        .class(h.props.card === true && "fd-skeleton-card")
        .children(
          h.props.swaps === true
            ? swapExample(h, shape, loaded, Message.PressedSwap())
            : skeleton(h, shape, label, count),
        ),
    );
  },
});

const rows = { label: "Loading chores", shape: "rows" } as const;

/** Skeleton props for the workbench, the story and tests. */
export const skeletonExamples = {
  text: { props: { label: "Loading announcements", shape: "text" } },
  rows: { props: rows },
  block: { props: { label: "Loading recipe picture", shape: "block" } },
  oneLine: { props: { label: "Loading travel time", shape: "text", count: 1 } },
  oneRow: { props: { ...rows, count: 1 } },
  manyRows: { props: { ...rows, count: 12 } },
  card: { props: { ...rows, card: true } },
  narrow: { props: { ...rows, card: true, narrow: true } },
  swapRows: { props: { ...rows, swaps: true } },
  swapText: { props: { label: "Loading announcements", shape: "text", swaps: true } },
  swapBlock: { props: { label: "Loading recipe picture", shape: "block", swaps: true } },
} as const;

/** Skeleton states as cases. */
export const SkeletonCases = Case.make(SkeletonExample, skeletonExamples);

/** Every shape of Skeleton, for the library overview. */
export const SkeletonShowcase = Html.component({
  name: "SkeletonShowcase",
  model,
  message: Message,
}).make({
  init,
  update: { PressedSwap: ($) => $.evolve({ loaded: !$.model.loaded }) },
  view: (h, { loaded }) =>
    h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(
          h,
          "Lines of text, three and one",
          h.div.class("fd-skeleton-wide").children(skeleton(h, "text", "Loading announcements")),
          h.div.class("fd-skeleton-wide").children(skeleton(h, "text", "Loading travel time", 1)),
        ),
        ShowcaseRow(
          h,
          "List rows in a card",
          h.div
            .class("fd-skeleton-wide fd-skeleton-card")
            .children(skeleton(h, "rows", "Loading chores")),
        ),
        ShowcaseRow(
          h,
          "Block",
          h.div.class("fd-skeleton-wide").children(skeleton(h, "block", "Loading recipe picture")),
        ),
        ShowcaseRow(
          h,
          "Rows in 320px",
          h.div
            .class("fd-skeleton-narrow fd-skeleton-card")
            .children(skeleton(h, "rows", "Loading lists", 2)),
        ),
        ShowcaseRow(
          h,
          "Swaps to loaded rows",
          h.div
            .class("fd-skeleton-wide")
            .children(swapExample(h, "rows", loaded, Message.PressedSwap())),
        ),
      ),
});

/** Skeleton's entry in the library overview. */
export const showcase: Showcase = {
  group: "Feedback",
  name: "Skeleton",
  component: SkeletonShowcase,
};
