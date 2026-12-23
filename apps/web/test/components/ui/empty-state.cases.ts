import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { EmptyState } from "../../../src/components/ui/empty-state.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { circleCheck } from "../../../src/components/ui/icons/circle-check.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { search } from "../../../src/components/ui/icons/search.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./empty-state.cases.css";

const Message = UiSchema.TaggedEnum({ PressedAction: {} });

const model = Schema.Struct({ presses: Schema.Int });

const init = () => ({ presses: 0 });

export const EmptyStateExample = Html.component({
  name: "EmptyStateExample",
  props: Schema.Struct({
    title: Schema.String,
    message: Schema.optional(Schema.String),
    icon: Schema.optional(Schema.String),
    action: Schema.optional(Schema.String),
    card: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }),
  },
  view: (h, { presses }) => {
    const { title, message, action } = h.props;

    const state = EmptyState(h, {
      title,
      message: message || undefined,
      icon: iconGlyphs.get(h.props.icon ?? ""),
      action: action ? Button(h, { label: action, onPress: Message.PressedAction() }) : undefined,
    });

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div
          .class(h.props.narrow === true && "fd-showcase-narrow")
          .children(
            h.props.card === true
              ? h.div.class("fd-empty-state-frame").children(Card(h, { children: [state] }))
              : state,
          ),
        h.output(`Presses: ${presses}`),
      );
  },
});

const chores = {
  title: "No chores tonight",
  message: "Chores you add for the evening show up here.",
  icon: "circle-check",
  action: "Add chore",
};

const long = {
  title: "Nothing planned for the week of the grandparents’ anniversary visit",
  message:
    "Dinners you plan for Monday through Sunday show up here, along with the recipes and the grocery lines they need.",
  icon: "calendar",
  action: "Add the slow-cooked chicken and vegetable casserole",
  narrow: true,
};

const unbroken = {
  title: "Supercalifragilisticexpialidocioushousehold",
  message: "Nothinghasbeenaddedtothisextraordinarilylonglistnameyet",
  action: "Supercalifragilisticexpialidocious",
  narrow: true,
};

/** Empty state props for the workbench, the story and tests. */
export const emptyStateExamples = {
  titleOnly: { props: { title: "No reminders due" } },
  message: {
    props: { title: chores.title, message: chores.message },
  },
  icon: { props: { title: chores.title, message: chores.message, icon: chores.icon } },
  everything: { props: chores },
  card: { props: { ...chores, card: true } },
  long: { props: long },
  unbroken: { props: unbroken },
} as const;

/** Empty state shapes as cases. */
export const EmptyStateCases = Case.make(EmptyStateExample, emptyStateExamples);

/** Every variant and state of Empty state, for the library overview. */
export const EmptyStateShowcase = Html.component({
  name: "EmptyStateShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }),
  },
  view: (h, { presses }) => {
    const press = Message.PressedAction();

    const inCard = EmptyState(h, {
      title: chores.title,
      message: chores.message,
      icon: circleCheck,
      action: Button(h, { label: chores.action, icon: plus, onPress: press }),
    });

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Title only", EmptyState(h, { title: "No reminders due" })),
      ShowcaseRow(
        h,
        "With a message",
        EmptyState(h, {
          title: "No recipes match",
          message: "Try a shorter word or clear the search.",
        }),
      ),
      ShowcaseRow(
        h,
        "With an icon",
        EmptyState(h, {
          title: "No events today",
          icon: calendar,
        }),
        EmptyState(h, {
          title: "No recipes match",
          message: "Try a shorter word.",
          icon: search,
        }),
      ),
      ShowcaseRow(
        h,
        "In a card",
        h.div.class("fd-empty-state-frame").children(Card(h, { children: [inCard] })),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken text in 320px",
        h.div.class("fd-showcase-narrow").children(
          EmptyState(h, {
            title: long.title,
            message: long.message,
            icon: calendar,
            action: Button(h, { label: long.action, onPress: press }),
          }),
          EmptyState(h, { title: unbroken.title, message: unbroken.message }),
        ),
      ),
      h.output(`Presses: ${presses}`),
    );
  },
});

/** Empty state's entry in the library overview. */
export const showcase: Showcase = {
  group: "Feedback",
  name: "Empty state",
  component: EmptyStateShowcase,
};
