import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { PageHeader } from "../../../src/components/ui/page-header.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedAction: { label: Schema.String },
  RequestedFocus: {},
});

const model = Schema.Struct({ last: Schema.String });

const init = () => ({ last: "nothing" });

const action = <M>(h: Html.H<M>, label: string, primary: boolean, onPress: M): View.Element<M> =>
  Button(h, {
    key: label,
    label,
    variant: primary ? "primary" : "secondary",
    icon: primary ? plus : undefined,
    onPress,
  });

export const PageHeaderExample = Html.component({
  name: "PageHeaderExample",
  props: Schema.Struct({
    title: Schema.String,
    subtitle: Schema.optional(Schema.String),
    secondaryAction: Schema.optional(Schema.String),
    primaryAction: Schema.optional(Schema.String),
    focusable: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($, { label }) => $.evolve({ last: label }),
    RequestedFocus: ($) => $.evolve({ last: "heading" }),
  },
  view: (h, { last }) => {
    const { title, subtitle, secondaryAction, primaryAction, focusable, narrow } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(narrow === true && "fd-showcase-narrow").children(
          PageHeader(h, {
            title,
            subtitle: subtitle === "" ? undefined : subtitle,
            id: focusable === true ? "page-title" : undefined,
            actions: [
              secondaryAction !== undefined &&
                secondaryAction !== "" &&
                action(
                  h,
                  secondaryAction,
                  false,
                  Message.PressedAction({ label: secondaryAction }),
                ),
              primaryAction !== undefined &&
                primaryAction !== "" &&
                action(h, primaryAction, true, Message.PressedAction({ label: primaryAction })),
            ],
          }),
        ),
        h.output(`Last pressed: ${last}`),
      );
  },
});

const meals = { title: "Meals", subtitle: "Dec 21 – 27" };

const twoActions = { secondaryAction: "Templates", primaryAction: "Add dinner" };

const longTitle = "Grandma and Grandpa’s holiday visit packing and grocery lists";

/** PageHeader props for the workbench, the story and tests. */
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

/** PageHeader states as cases. */
export const PageHeaderCases = Case.make(PageHeaderExample, pageHeaderExamples);

/** Every state of PageHeader, for the library overview. */
export const PageHeaderShowcase = Html.component({
  name: "PageHeaderShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($, { label }) => $.evolve({ last: label }),
    RequestedFocus: ($) => $.evolve({ last: "heading" }),
  },
  view: (h, { last }) => {
    const button = (label: string, primary = false) =>
      action(h, label, primary, Message.PressedAction({ label }));

    const narrow = (header: View.Element<typeof Message.Type>) =>
      h.div.class("fd-showcase-narrow").children(header);

    const full = (header: View.Element<typeof Message.Type>) =>
      h.div.style({ inlineSize: "100%" }).children(header);

    const long = {
      title: longTitle,
      subtitle: "Dec 21 – 27",
      actions: [button("Templates"), button("Add dinner", true)],
    };

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Title", full(PageHeader(h, { title: "Settings" }))),
      ShowcaseRow(h, "With a subtitle", full(PageHeader(h, meals))),
      ShowcaseRow(
        h,
        "One action",
        full(PageHeader(h, { title: "Lists", actions: [button("New list", true)] })),
      ),
      ShowcaseRow(
        h,
        "Two actions",
        full(
          PageHeader(h, {
            ...meals,
            actions: [button("Templates"), button("Add dinner", true)],
          }),
        ),
      ),
      ShowcaseRow(h, "Long title", full(PageHeader(h, long))),
      ShowcaseRow(h, "Long title in 320px", narrow(PageHeader(h, long))),
      ShowcaseRow(
        h,
        "Unbroken title in 320px",
        narrow(
          PageHeader(h, {
            title: pageHeaderExamples.unbroken.props.title,
            subtitle: pageHeaderExamples.unbroken.props.subtitle,
            actions: [button("Add dinner", true)],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long action labels in 320px",
        narrow(
          PageHeader(h, {
            title: "Meals",
            actions: [
              button(pageHeaderExamples.longActions.props.secondaryAction),
              button(pageHeaderExamples.longActions.props.primaryAction, true),
            ],
          }),
        ),
      ),
      h.output(`Last pressed: ${last}`),
    );
  },
});

/** PageHeader's entry in the library overview. */
export const showcase: Showcase = {
  group: "Layout",
  name: "Page header",
  component: PageHeaderShowcase,
};
