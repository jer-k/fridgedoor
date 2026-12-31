import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Separator } from "../../../src/components/ui/separator.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PressedButton: {} });

const model = Schema.Struct({});

const stack = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div
    .class(
      "flex w-full min-w-0 flex-col gap-3 font-sans text-body font-normal text-ink wrap-anywhere [&>p]:m-0",
    )
    .children(...children);

const inline = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div
    .class(
      "flex min-w-0 items-center gap-2 font-sans text-body font-normal text-ink wrap-anywhere [&>p]:m-0",
    )
    .children(...children);

export const separatorExampleProps = Schema.Struct({
  orientation: Schema.Literals(["horizontal", "vertical"]),
  label: Schema.optional(Schema.String),
  between: Schema.Literals(["text", "card", "buttons"]),
  narrow: Schema.optional(Schema.Boolean),
  first: Schema.optional(Schema.String),
  second: Schema.optional(Schema.String),
});

export const SeparatorExample = Html.component({
  name: "SeparatorExample",
  props: separatorExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({}),
  update: { PressedButton: ($) => $.model },
  view: (h) => {
    const { orientation, label, between, narrow } = h.props;
    const press = Message.PressedButton();

    const rule =
      orientation === "vertical"
        ? Separator(h, { orientation })
        : Separator(h, { label: label === "" ? undefined : label });

    const first =
      between === "buttons"
        ? Button(h, { label: h.props.first ?? "Edit", onPress: press })
        : h.p.children(h.props.first ?? "Dinner is at six.");

    const second =
      between === "text"
        ? h.p.children(h.props.second ?? "Bins go out tonight.")
        : Button(h, {
            label: h.props.second ?? (between === "card" ? "Delete dinner" : "Pin"),
            variant: between === "card" ? "danger" : "secondary",
            onPress: press,
          });

    const group =
      orientation === "vertical" ? inline(h, first, rule, second) : stack(h, first, rule, second);

    return h.div
      .class("w-full min-w-0", narrow === true && "max-w-[320px]")
      .children(
        between === "card"
          ? h.div.class("w-full max-w-96").children(Card(h, { children: [group] }))
          : group,
      );
  },
});

const horizontal = { orientation: "horizontal", between: "text" } as const;

const vertical = { orientation: "vertical", between: "text" } as const;

export const separatorExamples = {
  paragraphs: { props: horizontal },
  card: {
    props: {
      ...horizontal,
      between: "card",
      first: "Repeats every week.",
      second: "Delete dinner",
    },
  },
  buttons: { props: { ...vertical, between: "buttons", first: "Edit", second: "Pin" } },
  texts: { props: { ...vertical, first: "Today", second: "This week" } },
  labelled: {
    props: {
      ...horizontal,
      between: "buttons",
      label: "or",
      first: "Scan a recipe",
      second: "Type it in",
    },
  },
  long: {
    props: {
      ...horizontal,
      label: "or pick something from the recipes the whole household saved last month",
      narrow: true,
    },
  },
  unbroken: {
    props: { ...horizontal, label: "FamilyRecipesFromGrandmasKitchen", narrow: true },
  },
} as const;

export const SeparatorCases = Case.make(SeparatorExample, separatorExamples);

export const SeparatorShowcase = Html.component({
  name: "SeparatorShowcase",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const sample = (name: keyof typeof separatorExamples) =>
      SeparatorExample(h, { key: name, props: separatorExamples[name].props });

    const example = (label: string, child: View.Input<never, never>) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(h.p.class("m-0 text-caption text-muted wrap-anywhere").children(label), child);

    return h.div
      .class("@container mx-auto w-full max-w-5xl min-w-0")
      .children(
        h.div
          .class("grid min-w-0 grid-cols-1 items-start gap-6 @2xl:grid-cols-2")
          .children(
            example("Between paragraphs", sample("paragraphs")),
            example("Inside a card", sample("card")),
            example("Between buttons", sample("buttons")),
            example("Between text", sample("texts")),
            example("With a label", sample("labelled")),
            example(
              "Long labels in a narrow space",
              h.div
                .class("grid w-full max-w-[320px] grid-cols-1 gap-3")
                .children(
                  Separator(h, { label: separatorExamples.long.props.label }),
                  Separator(h, { label: separatorExamples.unbroken.props.label }),
                ),
            ),
          ),
      );
  },
});

export const showcase: Showcase = {
  group: "Display",
  name: "Separator",
  component: SeparatorShowcase,
};
