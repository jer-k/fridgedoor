import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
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

const skeleton = <M>(h: Html.H<M>, kind: SkeletonKind, label: string, count?: number) =>
  kind === "block" ? Skeleton(h, { label, kind }) : Skeleton(h, { label, kind, count });

const content = <M>(h: Html.H<M>, kind: SkeletonKind) => {
  if (kind === "block") return h.div.class("fd-skeleton-picture").children("Sheet-pan chicken");

  if (kind === "text") {
    return h.div.children(
      sentences.map((sentence) => h.p.key(sentence).class("fd-skeleton-line").children(sentence)),
    );
  }

  return List(h, {
    children: chores.map(({ title, detail }) =>
      ListRow(h, { key: title, title, detail, leading: h.span.class("fd-skeleton-mark") }),
    ),
  });
};

const swapExample = <M>(h: Html.H<M>, kind: SkeletonKind, loaded: boolean, onPress: M) => [
  Button(h, { key: "swap", label: loaded ? "Load again" : "Finish loading", onPress }),
  h.div
    .key(`content-${kind}`)
    .class("fd-skeleton-swap")
    .attr("data-testid", `swap-${kind}`)
    .children(loaded ? content(h, kind) : skeleton(h, kind, "Loading chores")),
];

export const SkeletonExample = Html.component({
  name: "SkeletonExample",
  props: Schema.Struct({
    label: Schema.String,
    kind: Schema.Literals(["text", "rows", "block"]),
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
    const { label, kind, count } = h.props;

    const shown =
      h.props.swaps === true
        ? swapExample(h, kind, loaded, Message.PressedSwap())
        : [skeleton(h, kind, label, count)];

    return h.div
      .class("fd-skeleton-case")
      .children(
        h.div
          .class(h.props.narrow === true && "fd-skeleton-narrow")
          .children(h.props.card === true ? [Card(h, { children: shown })] : shown),
      );
  },
});

const rows = { label: "Loading chores", kind: "rows" } as const;

/** Skeleton props for the workbench, the story and tests. */
export const skeletonExamples = {
  text: { props: { label: "Loading announcements", kind: "text" } },
  rows: { props: rows },
  block: { props: { label: "Loading recipe picture", kind: "block" } },
  oneLine: { props: { label: "Loading travel time", kind: "text", count: 1 } },
  oneRow: { props: { ...rows, count: 1 } },
  manyRows: { props: { ...rows, count: 12 } },
  card: { props: { ...rows, card: true } },
  narrow: { props: { ...rows, card: true, narrow: true } },
  swapRows: { props: { ...rows, swaps: true } },
  swapText: { props: { label: "Loading announcements", kind: "text", swaps: true } },
  swapBlock: { props: { label: "Loading recipe picture", kind: "block", swaps: true } },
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
            .class("fd-skeleton-wide")
            .children(Card(h, { children: [skeleton(h, "rows", "Loading chores")] })),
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
            .class("fd-skeleton-narrow")
            .children(Card(h, { children: [skeleton(h, "rows", "Loading lists", 2)] })),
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
