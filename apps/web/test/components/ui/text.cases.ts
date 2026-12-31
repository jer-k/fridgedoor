import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Text, textSizes, textTones, type TextTone } from "../../../src/components/ui/text.ts";
import { frame, unbroken } from "./piece-fixtures.ts";
import type { Showcase } from "./showcase.ts";

export const textExampleProps = Schema.Struct({
  text: Schema.String,
  size: Schema.optional(Schema.Literals(["body", "caption", "label", "metadata"])),
  tone: Schema.optional(Schema.Literals(["ink", "muted", "accent", "warning", "danger"])),
  strong: Schema.optional(Schema.Boolean),
  numbers: Schema.optional(Schema.Boolean),
  as: Schema.optional(Schema.Literals(["p", "span", "time", "code"])),
  narrow: Schema.optional(Schema.Boolean),
  rtl: Schema.optional(Schema.Boolean),
});

const sample = <M>(h: Html.H<M>, props: typeof textExampleProps.Type) => {
  const options = {
    size: props.size,
    tone: props.tone,
    strong: props.strong,
    numbers: props.numbers,
    children: [props.text],
  };

  switch (props.as) {
    case "span":
      return Text(h, { ...options, element: h.span });
    case "time":
      return Text(h, {
        ...options,
        element: h.time.attr("datetime", "2026-12-30T17:30:00-08:00"),
      });
    case "code":
      return Text(h, { ...options, element: h.code });
    default:
      return Text(h, options);
  }
};

export const TextExample = Html.component({
  name: "TextExample",
  props: textExampleProps,
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { narrow, rtl } = h.props;

    return h.div
      .class(
        "grid min-w-0 grid-cols-1 gap-3 p-4 font-sans text-body text-ink",
        narrow === true && "box-border w-full max-w-[320px]",
      )
      .attr("dir", rtl === true ? "rtl" : undefined)
      .attr("lang", rtl === true ? "ar" : undefined)
      .children(frame(h, sample(h, h.props)));
  },
});

const sentence = "Recycling goes out on Tuesday night.";

export const textExamples = {
  plain: { props: { text: sentence } },
  caption: { props: { text: "Kit · Evening", size: "caption", tone: "muted" } },
  label: { props: { text: "Recycling day", size: "label" } },
  metadata: { props: { text: "Added last Tuesday", size: "metadata" } },
  strong: { props: { text: "$12.50 earned", strong: true, numbers: true } },
  numbers: { props: { text: "05:30 remaining", numbers: true } },
  accent: { props: { text: "Finished", tone: "accent", strong: true } },
  warning: { props: { text: "Late since 5 PM", tone: "warning" } },
  danger: { props: { text: "Couldn’t save the list", tone: "danger" } },
  long: { props: { text: unbroken, narrow: true } },
  wrapping: {
    props: {
      text: "Recycling and garden waste go out together after dinner on Tuesday night.",
      narrow: true,
    },
  },
  inline: { props: { text: "Kit", as: "span" } },
  time: { props: { text: "5:30 PM", as: "time", numbers: true } },
  code: { props: { text: "display-kitchen", as: "code", size: "caption" } },
  rtl: { props: { text: "يخرج صندوق إعادة التدوير مساء الثلاثاء.", rtl: true } },
} as const;

export const TextCases = Case.make(TextExample, textExamples);

const toneWords: Record<TextTone, string> = {
  ink: "Tacos for dinner",
  muted: "Added by Kit",
  accent: "Done by Jules",
  warning: "Late since 5 PM",
  danger: "Couldn't save the list",
};

export const TextShowcase = Html.component({
  name: "TextShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const label = (content: string) =>
      Text(h, { size: "label", tone: "muted", children: [content] });

    const block = (name: string, ...examples: ReadonlyArray<View.Input<never, never>>) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          label(name),
          frame(h, h.div.class("grid min-w-0 grid-cols-1 gap-2").children(...examples)),
        );

    const labeled = (name: string, content: View.Input<never, never>) =>
      h.div
        .key(name)
        .class(
          "grid min-w-0 grid-cols-1 items-baseline gap-1 text-label @lg:grid-cols-[5em_minmax(0,1fr)] @lg:gap-3",
        )
        .children(label(name), content);

    const sizes = textSizes.map((size) => labeled(size, Text(h, { size, children: [sentence] })));

    const tones = textTones.map((tone) =>
      labeled(tone, Text(h, { tone, children: [toneWords[tone]] })),
    );

    const figures = (name: string, numbers: boolean) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-1")
        .children(
          label(name),
          h.div
            .class("whitespace-nowrap")
            .children(
              Text(h, { strong: true, numbers, children: ["$111.11"] }),
              Text(h, { strong: true, numbers, children: ["$488.88"] }),
            ),
        );

    return h.div.class("@container mx-auto w-full min-w-0 max-w-5xl").children(
      h.div.class("grid min-w-0 grid-cols-1 items-start gap-6 @2xl:grid-cols-2").children(
        h.div
          .class("grid min-w-0 grid-cols-1 gap-2")
          .children(
            label("Size"),
            frame(h, h.div.class("grid min-w-0 grid-cols-1 gap-4").children(...sizes)),
          ),
        h.div
          .class("grid min-w-0 grid-cols-1 gap-2")
          .children(
            label("Tone"),
            frame(h, h.div.class("grid min-w-0 grid-cols-1 gap-4").children(...tones)),
          ),
        block(
          "Emphasis",
          labeled("regular", Text(h, { children: ["Jules Park"] })),
          labeled("strong", Text(h, { strong: true, children: ["Jules Park"] })),
        ),
        h.div
          .class("grid min-w-0 grid-cols-1 gap-2")
          .children(
            label("Changing or aligned figures"),
            frame(
              h,
              h.div
                .class("grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-4")
                .children(figures("Proportional", false), figures("Tabular", true)),
            ),
          ),
        block(
          "Element semantics",
          labeled("span", sample(h, textExamples.inline.props)),
          labeled("time", sample(h, textExamples.time.props)),
          labeled("code", sample(h, textExamples.code.props)),
        ),
        h.div.class("grid min-w-0 grid-cols-1 gap-4").children(
          h.div
            .class("grid min-w-0 grid-cols-1 gap-2")
            .children(
              label("Wrapping in 320px"),
              h.div
                .class("box-border w-full max-w-[320px]")
                .children(frame(h, sample(h, textExamples.wrapping.props))),
            ),
          h.div
            .class("grid min-w-0 grid-cols-1 gap-2")
            .children(
              label("Unbroken text"),
              h.div
                .class("box-border w-full max-w-[320px]")
                .children(frame(h, sample(h, textExamples.long.props))),
            ),
          h.div.class("grid min-w-0 grid-cols-1 gap-2").children(
            label("Right to left"),
            h.div
              .attr("dir", "rtl")
              .attr("lang", "ar")
              .children(frame(h, sample(h, textExamples.rtl.props))),
          ),
        ),
      ),
    );
  },
});

export const TextShowcaseCases = Case.make(TextShowcase, { all: {} });

export const showcase: Showcase = { group: "Display", name: "Text", component: TextShowcase };
