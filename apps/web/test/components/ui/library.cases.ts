import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Icon } from "../../../src/components/ui/icon.ts";
import { Row } from "../../../src/components/ui/row.ts";
import { gaps, type Gap } from "../../../src/components/ui/stack.ts";
import { colorGroups } from "./docs/colors.ts";
import { iconGlyphs } from "./icons.ts";
import { showcaseGroups, type Showcase } from "./showcase.ts";
import "./library.cases.css";

const modules = import.meta.glob<{ readonly showcase: Showcase }>(
  ["./*.cases.ts", "!./library.cases.ts"],
  { eager: true },
);

/** Every component's showcase, by group and then by name. Empty groups are absent. */
export const librarySections = showcaseGroups
  .map((group) => ({
    group,
    showcases: Object.values(modules)
      .map((module) => module.showcase)
      .filter((showcase) => showcase.group === group)
      .toSorted((first, second) => first.name.localeCompare(second.name)),
  }))
  .filter((section) => section.showcases.length > 0);

const types = [
  { name: "display", sample: "Dinner" },
  { name: "title", sample: "Meals" },
  { name: "subtitle", sample: "This week" },
  { name: "heading", sample: "Tonight" },
  {
    name: "body",
    sample: "Sheet-pan chicken and greens",
  },
  { name: "label", sample: "Serves four" },
  { name: "caption", sample: "Kit · Evening" },
  { name: "metadata", sample: "Updated 5 minutes ago" },
];

const colors = colorGroups.flatMap(({ rows }) => rows.map(([name]) => name));

const corners = ["inner", "control", "card", "dialog", "pill"];

const anchor = (name: string) => `library-${name.toLowerCase().replaceAll(" ", "-")}`;

export const foundations = [
  "Spacing",
  "Borders",
  "Touch targets",
  "Typography",
  "Colors",
  "Corners",
  "Icons",
] as const;

const gapExamples: Record<Gap, string> = {
  "2xsmall": "Text and a close annotation",
  xsmall: "Label and description",
  small: "Adjacent actions or repeated rows",
  medium: "Heading and card content",
  large: "Cards in a section",
  xlarge: "Sections of a page",
  "2xlarge": "Sections on a wall",
  "3xlarge": "Independent page regions",
};

/** Headed at level 2, so no heading a showcase ends on can make the next one skip a level. */
const section = <M>(h: Html.H<M>, title: string, content: View.Input<M, any>) =>
  h.section
    .key(anchor(title))
    .class("fd-library__section")
    .id(anchor(title))
    .children(h.h2.children(title), content);

const group = <M>(h: Html.H<M>, title: string, ...sections: ReadonlyArray<View.Input<M, any>>) =>
  h.section
    .key(title)
    .class("fd-library__group")
    .attr("aria-labelledby", anchor(`group-${title}`))
    .children(h.h2.id(anchor(`group-${title}`)).children(title), ...sections);

const links = <M>(h: Html.H<M>, title: string, names: ReadonlyArray<string>) =>
  h.li.key(title).children(
    h.span.class("fd-library__group-name").children(title),
    h.div.class("fd-library__links").children(
      names.map((name) =>
        h.a
          .key(name)
          .attr("href", `#${anchor(name)}`)
          .children(name),
      ),
    ),
  );

export const specimen = <M>(
  h: Html.H<M>,
  name: (typeof foundations)[number],
  values: Readonly<Record<string, string>> = {},
) => {
  switch (name) {
    case "Spacing":
      return h.ul.class("fd-library__spacing").children(
        gaps.map((name) =>
          h.li.key(name).children(
            h.strong(name),
            h.div
              .class("fd-library__measure")
              .attr("data-size", name)
              .children(Row(h, { gap: name, children: [h.span, h.span] })),
            h.span(gapExamples[name], values[name] !== undefined && h.strong(` · ${values[name]}`)),
          ),
        ),
      );
    case "Borders":
      return h.ul
        .class("fd-library__tiles")
        .children(
          ["line", "control-border", "focus"].map((token) =>
            h.li
              .key(token)
              .children(
                h.span.class("fd-library__boundary").attr("data-token", token),
                token,
                values["hex-" + token] !== undefined && h.code(values["hex-" + token]),
              ),
          ),
        );
    case "Touch targets":
      return h.div
        .class("fd-library__targets")
        .children(
          h.span.class("fd-library__target").attr("aria-hidden", "true"),
          h.span(
            values.target
              ? `Minimum tap area · ${values.target} × ${values.target}`
              : "Minimum tap area · 44px standard, 56px wall",
          ),
        );
    case "Typography":
      return h.div
        .class("fd-library__types")
        .children(
          types.map(({ name, sample }) =>
            h.div
              .key(name)
              .children(
                h.p
                  .class("fd-library__note")
                  .children(
                    h.code(`text-${name}`),
                    values[name] !== undefined && ` · ${values[name]}`,
                  ),
                h.p.attr("data-type", name).children(sample),
              ),
          ),
        );
    case "Colors":
      return h.ul.class("fd-library__tiles").children(
        colors.map((name) =>
          h.li.key(name).children(
            h.span.class("fd-library__swatch").style({
              background: `var(--fd-orchard-${name})`,
            }),
            name,
          ),
        ),
      );
    case "Corners":
      return h.ul
        .class("fd-library__tiles")
        .children(
          corners.map((name) =>
            h.li
              .key(name)
              .children(
                h.span.class("fd-library__corner").attr("data-corner", name),
                values[name] ? `${name} · ${values[name]}` : name,
              ),
          ),
        );
    case "Icons":
      return h.ul
        .class("fd-library__tiles")
        .children(
          Array.from(iconGlyphs, ([name, icon]) =>
            h.li.key(name).children(Icon(h, { icon, size: 1.75 }), name),
          ),
        );
  }
};

const LibraryOverview = Html.component({
  name: "LibraryOverview",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.main.class("fd-library").children(
      h.h1.children("Component library"),
      h.nav.attr("aria-label", "Sections").children(
        h.ul.children(
          links(h, "Foundations", foundations),
          librarySections.map((entry) =>
            links(
              h,
              entry.group,
              entry.showcases.map((showcase) => showcase.name),
            ),
          ),
        ),
      ),
      group(
        h,
        "Foundations",
        foundations.map((name) => section(h, name, specimen(h, name))),
      ),
      librarySections.map((entry) =>
        group(
          h,
          entry.group,
          entry.showcases.map((showcase) =>
            section(h, showcase.name, showcase.component(h, { key: showcase.name })),
          ),
        ),
      ),
    ),
});

export const LibraryCases = Case.make(LibraryOverview, { overview: {} });
