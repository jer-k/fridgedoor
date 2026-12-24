import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Icon } from "../../../src/components/ui/icon.ts";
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
  { name: "display", sample: "Dinner", sizes: "56px, wall 76–97px", serif: true },
  { name: "title", sample: "Meals", sizes: "36px, wall 48–61px", serif: true },
  { name: "subtitle", sample: "This week", sizes: "24px, wall 34–43px", serif: true },
  { name: "heading", sample: "Tonight", sizes: "20px, wall 28–36px", serif: true },
  {
    name: "body",
    sample: "Sheet-pan chicken and greens",
    sizes: "16px, wall 22–28px",
    serif: false,
  },
  { name: "caption", sample: "Kit · Evening", sizes: "14px, wall 18–23px", serif: false },
];

const colors = [
  "canvas",
  "surface",
  "tint",
  "ink",
  "muted",
  "line",
  "accent",
  "accent-hover",
  "accent-surface",
  "on-accent",
  "control-border",
  "focus",
  "warning",
  "warning-surface",
  "danger",
  "danger-surface",
  "danger-surface-hover",
  "fill",
  "fill-hover",
  "scrim",
];

const corners = [
  { name: "inner", radius: "0.5rem" },
  { name: "control", radius: "var(--fd-orchard-control-radius)" },
  { name: "card", radius: "var(--fd-orchard-panel-radius)" },
  { name: "pill", radius: "999px" },
];

const anchor = (name: string) => `library-${name.toLowerCase().replaceAll(" ", "-")}`;

const foundations = ["Type", "Colors", "Corners", "Icons"];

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
        section(
          h,
          "Type",
          h.div.class("fd-library__types").children(
            types.map(({ name, sample, sizes, serif }) =>
              h.div.key(name).children(
                h.p.class("fd-library__note").children(`${name} · ${sizes}`),
                h.p
                  .class(serif ? "fd-library__serif" : "fd-library__sans")
                  .style({ fontSize: `var(--fd-ui-text-${name})` })
                  .children(sample),
              ),
            ),
          ),
        ),
        section(
          h,
          "Colors",
          h.ul.class("fd-library__tiles").children(
            colors.map((name) =>
              h.li.key(name).children(
                h.span.class("fd-library__swatch").style({
                  background: `var(--fd-orchard-${name})`,
                }),
                name,
              ),
            ),
          ),
        ),
        section(
          h,
          "Corners",
          h.ul
            .class("fd-library__tiles")
            .children(
              corners.map(({ name, radius }) =>
                h.li
                  .key(name)
                  .children(
                    h.span.class("fd-library__corner").style({ borderRadius: radius }),
                    name,
                  ),
              ),
            ),
        ),
        section(
          h,
          "Icons",
          h.ul
            .class("fd-library__tiles")
            .children(
              Array.from(iconGlyphs, ([name, icon]) =>
                h.li.key(name).children(Icon(h, { icon, size: 1.75 }), name),
              ),
            ),
        ),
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

/** The whole library on one page. */
export const LibraryCases = Case.make(LibraryOverview, { overview: {} });
