import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { PageHeader } from "../../../src/components/ui/page-header.ts";
import { Page, type PageWidth } from "../../../src/components/ui/page.ts";
import { Section } from "../../../src/components/ui/section.ts";
import type { Showcase } from "./showcase.ts";

const unbroken = "Grandmaschickenandvegetablecasserolerecipefromthecommunitycookbook";

const week = [
  "Monday · Sheet-pan chicken",
  "Tuesday · Bean tacos",
  "Wednesday · Tomato soup",
  "Thursday · Leftovers",
  "Friday · Homemade pizza",
  "Saturday · Vegetable curry",
  "Sunday · Mushroom risotto",
].join("     |     ");

const Message = UiSchema.TaggedEnum({ PressedAddDinner: {} });

const model = Schema.Struct({ lastAction: Schema.String });

const init = () => ({ lastAction: "nothing" });

type Content = {
  readonly title: string;
  readonly sections?: readonly [string, string] | undefined;
  readonly width?: PageWidth | undefined;
  readonly dinner?: boolean | undefined;
  readonly wide?: boolean | undefined;
  readonly long?: boolean | undefined;
};

const page = (h: Html.H<typeof Message.Type>, content: Content) => {
  const { title, width, long, sections: [first, second] = ["Tonight", "This week"] } = content;
  const name = long === true ? unbroken : title;
  const subtitle = "Dec 21 – 27";

  const add = Button(h, {
    label: "Add dinner",
    variant: "primary",
    onPress: Message.PressedAddDinner(),
  });

  const section = (heading: string, text: string) => {
    const card = Card(h, { children: [h.p.class("m-0").children(text)] });

    return Section(h, { title: heading, children: [card] });
  };

  return Page(h, {
    header: PageHeader(h, { title: name, subtitle, actions: [add] }),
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
          .class(
            "max-w-full overflow-x-auto rounded-control focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
          )
          .attrs({ role: "region", "aria-label": `${title} by day`, tabindex: "0" })
          .children(
            h.p
              .class(
                "m-0 box-border w-max min-w-full border border-line bg-surface p-3 whitespace-pre",
              )
              .children(week),
          ),
    ],
  });
};

const frame = (h: Html.H<typeof Message.Type>, content: Content, narrow?: boolean) =>
  h.article
    .class(
      `box-border w-full min-w-0 bg-canvas pb-4 text-body text-ink ${
        narrow === true ? "max-w-[320px] px-0" : "px-4"
      }`,
    )
    .children(page(h, content));

export const pageExampleProps = Schema.Struct({
  title: Schema.String,
  width: Schema.optional(Schema.Literals(["full", "reading"])),
  dinner: Schema.optional(Schema.Boolean),
  wide: Schema.optional(Schema.Boolean),
  long: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
});

export const PageExample = Html.component({
  name: "PageExample",
  props: pageExampleProps,
  model,
  message: Message,
}).make({
  init,
  update: { PressedAddDinner: ($) => $.evolve({ lastAction: "Add dinner" }) },
  view: (h, { lastAction }) =>
    h.div
      .class("grid w-full min-w-0 grid-cols-1 gap-3")
      .children(
        frame(h, h.props, h.props.narrow),
        h.output.class("wrap-anywhere").children(`Last action: ${lastAction}`),
      ),
});

export const pageExamples = {
  full: { props: { title: "Meals" } },
  reading: { props: { title: "Meals", width: "reading" } },
  leftOut: { props: { title: "Meals", dinner: false } },
  wide: { props: { title: "Meals", wide: true } },
  long: { props: { title: "Meals", long: true, narrow: true } },
} as const;

export const PageCases = Case.make(PageExample, pageExamples);

export const PageShowcase = Html.component({
  name: "PageShowcase",
  model,
  message: Message,
}).make({
  init,
  update: { PressedAddDinner: ($) => $.evolve({ lastAction: "Add dinner" }) },
  view: (h, { lastAction }) => {
    const show = (title: string, content: Content, narrow?: boolean) =>
      h.div
        .class("grid min-w-0 grid-cols-1 gap-2")
        .children(
          h.p.class("m-0 font-sans text-body font-semibold text-ink").children(title),
          frame(h, content, narrow),
        );

    return h.div.class("mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6").children(
      show("Full width", {
        title: "Meals",
        sections: ["Dinner tonight", "Dinners this week"],
      }),
      show("Reading width", {
        title: "Meals",
        sections: ["Tonight’s dinner", "Meals this week"],
        width: "reading",
      }),
      h.div
        .class(
          "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,28rem),1fr))] items-start gap-5",
        )
        .children(
          show("First section omitted", {
            title: "Meals",
            sections: ["Dinner to shop for", "Remaining meals"],
            dinner: false,
          }),
          show("Wide schedule", {
            title: "Meals",
            sections: ["Dinner today", "The rest of the week"],
            wide: true,
          }),
          show(
            "Long and unbroken text in 320px",
            {
              title: "Recipes",
              sections: ["Family favorite", "Saved this month"],
              long: true,
            },
            true,
          ),
        ),
      h.output.class("wrap-anywhere").children(`Last action: ${lastAction}`),
    );
  },
});

export const showcase: Showcase = { group: "Layout", name: "Page", component: PageShowcase };
