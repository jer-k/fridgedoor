import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Text, textSizes, textTones, type TextTone } from "../../../src/components/ui/text.ts";
import { frame, unbroken } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const props = Schema.Struct({
  text: Schema.String,
  size: Schema.optional(Schema.Literals(["body", "caption"])),
  tone: Schema.optional(Schema.Literals(["ink", "muted", "accent", "warning", "danger"])),
  strong: Schema.optional(Schema.Boolean),
  numbers: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

export const TextExample = Html.component({
  name: "TextExample",
  props,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { narrow, numbers, rtl, size, strong, text, tone } = h.props;

    return h.div
      .class("fd-piece-example", narrow === true && "fd-piece-narrow")
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(frame(h, Text(h, { size, tone, strong, numbers, children: [text] })));
  },
});

const sentence = "Recycling goes out on Tuesday night.";

/** Text props for the workbench, the story and tests. */
export const textExamples = {
  plain: { props: { text: sentence } },
  caption: { props: { text: "Kit · Evening", size: "caption", tone: "muted" } },
  strong: { props: { text: "$12.50 earned", strong: true, numbers: true } },
  long: { props: { text: unbroken, narrow: true } },
  rtl: { props: { text: sentence, rtl: true } },
} as const;

/** Text states as cases. */
export const TextCases = Case.make(TextExample, textExamples);

const toneWords: Record<TextTone, string> = {
  ink: "Tacos for dinner",
  muted: "Added by Kit",
  accent: "Done by Jules",
  warning: "Late since 5 PM",
  danger: "Couldn't save the list",
};

/** Every state of Text, for the library overview. */
export const TextShowcase = Html.component({
  name: "TextShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      textSizes.map((size) =>
        ShowcaseRow(
          h,
          size === "body" ? "size: body (default)" : "size: caption",
          frame(h, Text(h, { size, children: [sentence] })),
        ),
      ),
      ShowcaseRow(
        h,
        "tone",
        frame(
          h,
          textTones.map((tone) => Text(h, { tone, children: [`${tone}: ${toneWords[tone]}`] })),
        ),
      ),
      ShowcaseRow(h, "strong", frame(h, Text(h, { strong: true, children: ["Jules Park"] }))),
      ShowcaseRow(
        h,
        "numbers: figures line up (bottom pair)",
        frame(
          h,
          Text(h, { children: ["$111.11"] }),
          Text(h, { children: ["$488.88"] }),
          Text(h, { numbers: true, children: ["$111.11"] }),
          Text(h, { numbers: true, children: ["$488.88"] }),
        ),
      ),
    ),
});

/** The Text showcase by itself, for browser tests and pictures. */
export const TextShowcaseCases = Case.make(TextShowcase, { all: {} });

/** Text's entry in the library overview. */
export const showcase: Showcase = { group: "Display", name: "Text", component: TextShowcase };
