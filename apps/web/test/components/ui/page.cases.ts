import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Page, type PageWidth } from "../../../src/components/ui/page.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./page.cases.css";

const unbroken = "Grandmaschickenandvegetablecasserolerecipefromthecommunitycookbook";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Content = {
  readonly title: string;
  readonly sections?: readonly [string, string] | undefined;
  readonly width?: PageWidth | undefined;
  readonly dinner?: boolean | undefined;
  readonly wide?: boolean | undefined;
  readonly long?: boolean | undefined;
};

/** `embedded` keeps the overview to one `h1` by drawing lower heading levels. */
const page = <M>(h: Html.H<M>, content: Content, embedded: boolean) => {
  const { title, width, long, sections: [first, second] = ["Tonight", "This week"] } = content;
  const Title = embedded ? h.h3 : h.h1;
  const Heading = embedded ? h.h4 : h.h2;

  const section = (heading: string, text: string) =>
    h.section
      .key(heading)
      .class("fd-page-section")
      .children(
        Heading.class("fd-page-heading").children(heading),
        h.p.class("fd-page-card").children(text),
      );

  return Page(h, {
    header: h.header
      .class("fd-page-header")
      .children(
        h.div.children(
          Title.class("fd-page-title").children(long === true ? unbroken : title),
          h.p.class("fd-page-note").children("Dec 21 – 27"),
        ),
        Button(h, { label: "Add dinner", variant: "primary" }),
      ),
    width,
    children: [
      content.dinner === false
        ? false
        : section(
            first,
            long === true
              ? `Sheet-pan chicken and greens, with the sauce from ${unbroken}.`
              : "Sheet-pan chicken and greens",
          ),
      section(
        second,
        "Tacos on Tuesday, leftovers on Thursday and homemade pizza with the neighbours on Friday evening.",
      ),
      content.wide === true &&
        h.div
          .class("fd-page-wide")
          .attrs({ role: "region", "aria-label": `${title} by day`, tabindex: "0" })
          .children(
            h.div
              .class("fd-page-wide__columns")
              .children(days.map((day, index) => h.div.key(day).children(index === 0 && day))),
          ),
    ],
  });
};

const frame = <M>(h: Html.H<M>, content: Content, embedded: boolean, narrow?: boolean) =>
  h.div
    .class("fd-page-frame")
    .attr("data-narrow", narrow === true ? "" : undefined)
    .children(page(h, content, embedded));

export const PageExample = Html.component({
  name: "PageExample",
  props: Schema.Struct({
    title: Schema.String,
    width: Schema.optional(Schema.Literals(["full", "reading"])),
    dinner: Schema.optional(Schema.Boolean),
    wide: Schema.optional(Schema.Boolean),
    long: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => frame(h, h.props, false, h.props.narrow),
});

/** Page props for the workbench, the story and tests. */
export const pageExamples = {
  full: { props: { title: "Meals" } },
  reading: { props: { title: "Settings", width: "reading" } },
  leftOut: { props: { title: "Meals", dinner: false } },
  wide: { props: { title: "Meals", wide: true } },
  long: { props: { title: "Meals", long: true, narrow: true } },
} as const;

/** Page layouts as cases. */
export const PageCases = Case.make(PageExample, pageExamples);

/** Every width of Page and its awkward content, for the library overview. */
export const PageShowcase = Html.component({
  name: "PageShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(
          h,
          "Header and two sections, full width",
          frame(h, { title: "Meals", sections: ["Dinner tonight", "Dinners this week"] }, true),
        ),
        ShowcaseRow(
          h,
          "Reading width",
          frame(
            h,
            {
              title: "Settings",
              sections: ["Dinner reminder", "Planned dinners"],
              width: "reading",
            },
            true,
          ),
        ),
        ShowcaseRow(
          h,
          "A child left out",
          frame(
            h,
            {
              title: "Lists",
              sections: ["Dinner to shop for", "More dinners to shop for"],
              dinner: false,
            },
            true,
          ),
        ),
        ShowcaseRow(
          h,
          "A child wider than the page",
          frame(
            h,
            { title: "Planner", sections: ["Dinner today", "The rest of the week"], wide: true },
            true,
          ),
        ),
        ShowcaseRow(
          h,
          "Long and unbroken text in 320px",
          frame(
            h,
            { title: "Recipes", sections: ["Family favorite", "Saved this month"], long: true },
            true,
            true,
          ),
        ),
      ),
});

/** Page's entry in the library overview. */
export const showcase: Showcase = { group: "Layout", name: "Page", component: PageShowcase };
