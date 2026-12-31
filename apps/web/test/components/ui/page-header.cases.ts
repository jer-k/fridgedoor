import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { PageHeader } from "../../../src/components/ui/page-header.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedAction: { label: Schema.String },
});

const model = Schema.Struct({ last: Schema.String });

const init = () => ({ last: "nothing" });

export const pageHeaderExampleProps = Schema.Struct({
  title: Schema.String,
  subtitle: Schema.optional(Schema.String),
  secondaryAction: Schema.optional(Schema.String),
  primaryAction: Schema.optional(Schema.String),
  focusable: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
});

function example(h: Html.H<typeof Message.Type>, props: typeof pageHeaderExampleProps.Type) {
  const { title, subtitle, secondaryAction, primaryAction, focusable, narrow } = props;

  const action = (label: string | undefined, primary: boolean) =>
    label !== undefined &&
    label !== "" &&
    Button(h, {
      key: primary ? "primary" : "secondary",
      label,
      variant: primary ? "primary" : "secondary",
      icon: primary ? plus : undefined,
      onPress: Message.PressedAction({ label }),
    });

  return h.div.class(narrow === true ? "w-full min-w-0 max-w-[320px]" : "w-full min-w-0").children(
    PageHeader(h, {
      title,
      subtitle: subtitle === "" ? undefined : subtitle,
      id: focusable === true ? "page-title" : undefined,
      actions: [action(secondaryAction, false), action(primaryAction, true)],
    }),
  );
}

export const PageHeaderExample = Html.component({
  name: "PageHeaderExample",
  props: pageHeaderExampleProps,
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($, { label }) => $.evolve({ last: label }),
  },
  view: (h, { last }) =>
    h.div
      .class("box-border grid w-full min-w-0 grid-cols-1 gap-5 p-4")
      .children(
        example(h, h.props),
        h.output.class("wrap-anywhere").children(`Last pressed: ${last}`),
      ),
});

const meals = { title: "Meals", subtitle: "Dec 21 – 27" };

const twoActions = { secondaryAction: "Templates", primaryAction: "Add dinner" };

const longTitle = "Grandma and Grandpa’s holiday visit packing and grocery lists";

export const pageHeaderExamples = {
  titleOnly: { props: { title: "Settings" } },
  subtitle: { props: meals },
  oneAction: { props: { title: "Lists", primaryAction: "New list" } },
  twoActions: { props: { ...meals, ...twoActions } },
  focusable: { props: { ...meals, focusable: true } },
  long: { props: { ...meals, ...twoActions, title: longTitle } },
  longNarrow: { props: { ...meals, ...twoActions, title: longTitle, narrow: true } },
  unbroken: {
    props: {
      title: "Supercalifragilisticexpialidocioushousehold",
      subtitle: "Supercalifragilisticexpialidocioushouseholdcalendarsubscription",
      primaryAction: "Add dinner",
      narrow: true,
    },
  },
  longActions: {
    props: {
      title: "Meals",
      secondaryAction: "Copy last week’s dinners to this week",
      primaryAction: "Add these ingredients to the grocery list",
      narrow: true,
    },
  },
} as const;

export const PageHeaderCases = Case.make(PageHeaderExample, pageHeaderExamples);

export const PageHeaderShowcase = Html.component({
  name: "PageHeaderShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($, { label }) => $.evolve({ last: label }),
  },
  view: (h, { last }) => {
    const show = (key: keyof typeof pageHeaderExamples, title: string) =>
      Card(h, { title, children: [example(h, pageHeaderExamples[key].props)] });

    return h.div
      .class("mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6")
      .children(
        h.div
          .class(
            "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,28rem),1fr))] items-start gap-5",
          )
          .children(
            show("titleOnly", "Title only"),
            show("subtitle", "With a subtitle"),
            show("oneAction", "One action"),
            show("twoActions", "Two actions"),
            show("long", "Long title"),
            show("longNarrow", "Long title in 320px"),
            show("unbroken", "Unbroken text in 320px"),
            show("longActions", "Long actions in 320px"),
          ),
        h.output.class("wrap-anywhere").children(`Last pressed: ${last}`),
      );
  },
});

export const showcase: Showcase = {
  group: "Layout",
  name: "Page header",
  component: PageHeaderShowcase,
};
