import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { HiddenText } from "../../../src/components/ui/hidden-text.ts";
import { Text } from "../../../src/components/ui/text.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ AddedItem: {} });

const model = Schema.Struct({ count: Schema.Int });

const announcement = (count: number, hiddenLabel: string) =>
  count === 0 ? "" : `${hiddenLabel}. ${count} on the list.`;

export const hiddenTextExampleProps = Schema.Struct({
  mode: Schema.optional(Schema.Literals(["status", "inline", "standalone"])),
  label: Schema.String,
  hiddenLabel: Schema.optional(Schema.String),
  narrow: Schema.optional(Schema.Boolean),
});

export const HiddenTextExample = Html.component({
  name: "HiddenTextExample",
  props: hiddenTextExampleProps,
  model,
  message: Message,
}).make({
  init: () => ({ count: 0 }),
  update: { AddedItem: ($) => $.evolve({ count: $.model.count + 1 }) },
  view: (h, { count }) => {
    const { mode = "status", label, narrow } = h.props;
    const hiddenLabel = h.props.hiddenLabel ?? hiddenTextExamples.status.props.hiddenLabel;
    const status = announcement(count, hiddenLabel);
    const transcript = mode === "status" ? status : [hiddenLabel, label].filter(Boolean).join(" ");

    const sample = () => {
      if (mode === "status") {
        return [
          Button(h, { label, onPress: Message.AddedItem() }),
          HiddenText(h, { element: h.p.attr("role", "status"), children: [status] }),
        ];
      }

      if (mode === "inline") {
        return [
          Text(h, {
            numbers: true,
            children: [HiddenText(h, { element: h.span, children: [hiddenLabel, " "] }), label],
          }),
        ];
      }

      return [HiddenText(h, { children: [hiddenLabel] }), Text(h, { children: [label] })];
    };

    return h.div.class("min-w-0", narrow === true && "max-w-72").children(
      Card(h, {
        title: titles[mode],
        children: [
          h.div
            .class("grid min-w-0 grid-cols-1 gap-2")
            .children(
              Text(h, { size: "label", tone: "muted", children: ["On screen"] }),
              h.div.class("flex min-h-target min-w-0 items-center").children(...sample()),
            ),
          h.div
            .attr("aria-hidden", "true")
            .class("grid min-w-0 grid-cols-1 gap-2 border-0 border-t border-solid border-line pt-4")
            .children(
              Text(h, {
                size: "label",
                tone: "muted",
                children: [mode === "status" ? "Live announcement" : "Screen reader text"],
              }),
              Text(h, {
                children: [transcript === "" ? `Press ${label} to try it.` : `“${transcript}”`],
              }),
            ),
        ],
      }),
    );
  },
});

const titles = {
  status: "Live status",
  inline: "Inline context",
  standalone: "Standalone text",
} as const;

export const hiddenTextExamples = {
  status: { props: { label: "Add milk", hiddenLabel: "Added milk" } },
  inline: {
    props: { mode: "inline", label: "30 min", hiddenLabel: "Duration" },
  },
  standalone: {
    props: { mode: "standalone", label: "Lemon pasta", hiddenLabel: "Tonight’s dinner:" },
  },
  narrow: {
    props: {
      mode: "inline",
      label: "3 upcoming",
      hiddenLabel: "Family calendar events:",
      narrow: true,
    },
  },
} as const;

export const HiddenTextCases = Case.make(HiddenTextExample, hiddenTextExamples);

export const HiddenTextShowcase = Html.component({
  name: "HiddenTextShowcase",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.div
      .class("@container mx-auto w-full min-w-0 max-w-5xl")
      .children(
        h.div
          .class("grid min-w-0 grid-cols-1 items-start gap-6 @4xl:grid-cols-3")
          .children(
            ...(["status", "inline", "standalone"] as const).map((key) =>
              HiddenTextExample(h, { key, props: hiddenTextExamples[key].props }),
            ),
          ),
      ),
});

export const HiddenTextShowcaseCases = Case.make(HiddenTextShowcase, { all: {} });

export const showcase: Showcase = {
  group: "Feedback",
  name: "Hidden Text",
  component: HiddenTextShowcase,
};
