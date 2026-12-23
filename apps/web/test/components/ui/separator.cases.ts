import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Separator } from "../../../src/components/ui/separator.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./separator.cases.css";

const Message = UiSchema.TaggedEnum({ PressedButton: {} });

const model = Schema.Struct({});

const stack = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div.class("fd-showcase-separator-stack").children(...children);

const inline = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div.class("fd-showcase-separator-inline").children(...children);

export const SeparatorExample = Html.component({
  name: "SeparatorExample",
  props: Schema.Struct({
    orientation: Schema.Literals(["horizontal", "vertical"]),
    label: Schema.optional(Schema.String),
    between: Schema.Literals(["text", "card", "buttons"]),
    narrow: Schema.optional(Schema.Boolean),
  }),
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

    const [first, second] =
      between === "buttons"
        ? [
            Button(h, { label: "Save", variant: "primary", onPress: press }),
            Button(h, { label: "Delete", variant: "danger", onPress: press }),
          ]
        : [h.p.children("Dinner is at six."), h.p.children("Bins go out tonight.")];

    const group =
      orientation === "vertical" ? inline(h, first, rule, second) : stack(h, first, rule, second);

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div
          .class(narrow === true ? "fd-showcase-narrow" : "fd-showcase-row")
          .children(
            between === "card"
              ? h.div.class("fd-showcase-separator-frame").children(Card(h, { children: [group] }))
              : group,
          ),
      );
  },
});

const horizontal = { orientation: "horizontal", between: "text" } as const;

const vertical = { orientation: "vertical", between: "text" } as const;

/** Separator props for the workbench, the story and tests. */
export const separatorExamples = {
  paragraphs: { props: horizontal },
  card: { props: { ...horizontal, between: "card" } },
  buttons: { props: { ...vertical, between: "buttons" } },
  texts: { props: vertical },
  labelled: { props: { ...horizontal, between: "buttons", label: "or" } },
  long: {
    props: {
      ...horizontal,
      label: "or pick something from the recipes the whole household saved last month",
      narrow: true,
    },
  },
  unbroken: {
    props: { ...horizontal, label: "Supercalifragilisticexpialidocioushousehold", narrow: true },
  },
} as const;

/** Separator states as cases. */
export const SeparatorCases = Case.make(SeparatorExample, separatorExamples);

/** Every orientation and label of Separator, for the library overview. */
export const SeparatorShowcase = Html.component({
  name: "SeparatorShowcase",
  model,
  message: Message,
}).make({
  init: () => ({}),
  update: { PressedButton: ($) => $.model },
  view: (h) => {
    const press = Message.PressedButton();

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Between paragraphs",
        stack(h, h.p.children("Dinner is at six."), Separator(h), h.p.children("Bins go out.")),
      ),
      ShowcaseRow(
        h,
        "Inside a card",
        h.div.class("fd-showcase-separator-frame").children(
          Card(h, {
            children: [
              stack(
                h,
                h.p.children("Repeats every week."),
                Separator(h),
                Button(h, { label: "Delete dinner", variant: "danger", onPress: press }),
              ),
            ],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Vertical",
        inline(
          h,
          Button(h, { label: "Save", variant: "primary", onPress: press }),
          Separator(h, { orientation: "vertical" }),
          Button(h, { label: "Delete", variant: "danger", onPress: press }),
        ),
        inline(
          h,
          h.span.children("Today"),
          Separator(h, { orientation: "vertical" }),
          h.span.children("This week"),
        ),
      ),
      ShowcaseRow(
        h,
        "With a label",
        stack(
          h,
          Button(h, { label: "Scan a recipe", onPress: press }),
          Separator(h, { label: "or" }),
          Button(h, { label: "Type it in", onPress: press }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken labels in 320px",
        h.div.class("fd-showcase-narrow").children(
          stack(
            h,
            Separator(h, {
              label: "or pick something from the recipes the whole household saved last month",
            }),
            Separator(h, { label: "Supercalifragilisticexpialidocioushousehold" }),
          ),
        ),
      ),
    );
  },
});

/** Separator's entry in the library overview. */
export const showcase: Showcase = {
  group: "Display",
  name: "Separator",
  component: SeparatorShowcase,
};
