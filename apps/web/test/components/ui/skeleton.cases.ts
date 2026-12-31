import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { Skeleton, type SkeletonKind } from "../../../src/components/ui/skeleton.ts";
import type { Showcase } from "./showcase.ts";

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
  if (kind === "block") {
    return h.div
      .class("grid box-border h-32 place-items-center rounded-card bg-tint")
      .children("Sheet-pan chicken");
  }

  if (kind === "text") {
    return h.div.children(
      sentences.map((sentence) =>
        h.p.key(sentence).class("m-0 text-body wrap-anywhere").children(sentence),
      ),
    );
  }

  return List(h, {
    children: chores.map(({ title, detail }) =>
      ListRow(h, {
        key: title,
        title,
        detail,
        leading: h.span.class("block box-border size-6 rounded-pill border border-control"),
      }),
    ),
  });
};

export const skeletonExampleProps = Schema.Struct({
  label: Schema.String,
  kind: Schema.Literals(["text", "rows", "block"]),
  count: Schema.optional(Schema.Int),
  card: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  swaps: Schema.optional(Schema.Boolean),
  embedded: Schema.optional(Schema.Boolean),
});

export const SkeletonExample = Html.component({
  name: "SkeletonExample",
  props: skeletonExampleProps,
  model,
  message: Message,
}).make({
  init,
  update: { PressedSwap: ($) => $.evolve({ loaded: !$.model.loaded }) },
  view: (h, { loaded }) => {
    const { label, kind, count, swaps, narrow, card, embedded } = h.props;
    const placeholder = skeleton(h, kind, label, count);

    const shown =
      swaps === true
        ? [
            Button(h, {
              key: "swap",
              label: loaded ? "Load again" : "Finish loading",
              onPress: Message.PressedSwap(),
            }),
            h.div
              .key(`content-${kind}`)
              .class("mt-3")
              .attr("data-testid", `swap-${kind}`)
              .children(loaded ? content(h, kind) : placeholder),
          ]
        : [placeholder];

    return h.div
      .class(
        "box-border grid min-w-0 grid-cols-1 gap-3 font-sans text-body font-normal text-ink",
        embedded !== true && "p-4",
      )
      .children(
        h.div
          .class(narrow === true && "box-border w-[320px] max-w-full")
          .children(...(card === true ? [Card(h, { children: shown })] : shown)),
      );
  },
});

const rows = { label: "Loading chores", kind: "rows" } as const;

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

export const SkeletonCases = Case.make(SkeletonExample, skeletonExamples);

export const SkeletonShowcase = Html.component({
  name: "SkeletonShowcase",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const example = (label: string, name: keyof typeof skeletonExamples) =>
      h.div
        .key(label)
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p.class("m-0 text-caption font-semibold text-muted").children(label),
          SkeletonExample(h, {
            key: name,
            props: { ...skeletonExamples[name].props, embedded: true },
          }),
        );

    const group = (title: string, ...examples: ReadonlyArray<ReturnType<typeof example>>) =>
      h.section
        .class("grid min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 3, children: [title] }),
          h.div
            .class("grid min-w-0 grid-cols-1 items-start gap-4 @2xl:grid-cols-2")
            .children(...examples),
        );

    return h.div
      .class("@container mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6")
      .children(
        group(
          "Shapes",
          example("Text lines", "text"),
          example("One text line", "oneLine"),
          example("List rows", "rows"),
          example("One list row", "oneRow"),
          example("Block", "block"),
        ),
        group(
          "Containers and length",
          example("List rows in a card", "card"),
          example("List rows in a 320px card", "narrow"),
          example("Twelve list rows", "manyRows"),
        ),
        group(
          "Loaded content",
          example("Rows", "swapRows"),
          example("Text", "swapText"),
          example("Block", "swapBlock"),
        ),
      );
  },
});

export const showcase: Showcase = {
  group: "Feedback",
  name: "Skeleton",
  component: SkeletonShowcase,
};
