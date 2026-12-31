import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Icon } from "../../../src/components/ui/icon.ts";
import { search } from "../../../src/components/ui/icons/search.ts";
import { Text } from "../../../src/components/ui/text.ts";
import { iconGlyphs } from "./icons.ts";
import type { Showcase } from "./showcase.ts";

const iconSize = Schema.Union([Schema.Finite, Schema.Literals(["control", "default"])]);

export const iconExampleProps = Schema.Struct({
  glyph: Schema.String,
  size: Schema.optional(iconSize),
  label: Schema.optional(Schema.String),
  usage: Schema.optional(Schema.Literals(["decorative", "standalone"])),
});

export const IconExample = Html.component({
  name: "IconExample",
  props: iconExampleProps,
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { glyph, label, size, usage = "standalone" } = h.props;
    const icon = iconGlyphs.get(glyph) ?? search;

    return h.div.class("flex min-h-target min-w-0 items-center gap-2 text-body text-ink").children(
      Icon(h, {
        icon,
        label: usage === "standalone" && label?.trim() ? label : undefined,
        size: size === "default" ? undefined : size,
      }),
      usage === "decorative" && h.span.class("min-w-0 wrap-anywhere").children(label ?? glyph),
    );
  },
});

export const iconExamples = {
  playground: { props: { glyph: "search", label: "Search calendars", size: "default" } },
  decorative: {
    props: { glyph: "calendar", label: "Family calendar", usage: "decorative" },
  },
  labelled: { props: { glyph: "triangle-alert", label: "Warning" } },
  defaultSize: {
    props: { glyph: "shopping-cart", label: "Shopping list", size: "default" },
  },
  numericSize: { props: { glyph: "shopping-cart", label: "Shopping list", size: 1.75 } },
  controlSize: {
    props: { glyph: "shopping-cart", label: "Shopping list", size: "control" },
  },
} as const;

export const IconCases = Case.make(IconExample, iconExamples);

const sample = <M>(
  h: Html.H<M>,
  title: string,
  description: string,
  example: (typeof iconExamples)[keyof typeof iconExamples],
) =>
  Card(h, {
    children: [
      Text(h, { strong: true, children: [title] }),
      IconExample(h, { key: title, props: example.props }),
      Text(h, { size: "caption", tone: "muted", children: [description] }),
    ],
  });

export const IconShowcase = Html.component({
  name: "IconShowcase",
  props: Schema.Struct({ headingLevel: Schema.optional(Schema.Literals([2, 3])) }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const headingLevel = h.props.headingLevel ?? 3;

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-6")
      .children(
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: headingLevel, size: "subtitle", children: ["Accessible naming"] }),
            h.div
              .class("grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-4")
              .children(
                sample(
                  h,
                  "Decorative",
                  "The text gives the icon its meaning.",
                  iconExamples.decorative,
                ),
                sample(h, "Standalone", "The icon is labelled “Warning”.", iconExamples.labelled),
              ),
          ),
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: headingLevel, size: "subtitle", children: ["Sizes"] }),
            h.div
              .class("grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-4")
              .children(
                sample(h, "Default", "1.2em, relative to the text.", iconExamples.defaultSize),
                sample(h, "Numeric", "1.75em in this example.", iconExamples.numericSize),
                sample(h, "Control", "20px standard, 28px wall.", iconExamples.controlSize),
              ),
          ),
      );
  },
});

/** All available glyphs in a responsive list, for stories and foundation references. */
export const IconGlyphGallery = Html.component({
  name: "IconGlyphGallery",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    Card(h, {
      children: [
        h.ul
          .class(
            "m-0 grid min-w-0 list-none grid-cols-[repeat(auto-fit,minmax(min(100%,max(9em,18%)),1fr))] gap-x-2 gap-y-5 p-0 text-caption",
          )
          .children(
            Array.from(iconGlyphs, ([name, icon]) =>
              h.li
                .key(name)
                .class("flex min-w-0 items-center gap-2 text-ink")
                .children(
                  Icon(h, { icon, size: 1.75 }),
                  h.span.class("min-w-0 wrap-anywhere").children(name),
                ),
            ),
          ),
      ],
    }),
});

export const IconGallery = Html.component({
  name: "IconGallery",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.div
      .class("mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6")
      .children(
        h.section
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 2, size: "subtitle", children: ["Glyphs"] }),
            IconGlyphGallery(h, {}),
          ),
        IconShowcase(h, { props: { headingLevel: 2 } }),
      ),
});

export const IconGalleryCases = Case.make(IconGallery, { all: {} });

export const showcase: Showcase = { group: "Display", name: "Icon", component: IconShowcase };
