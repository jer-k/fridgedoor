import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { EmptyState } from "../../../src/components/ui/empty-state.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { iconGlyphs } from "./icons.ts";
import type { Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ PressedAction: {} });

const model = Schema.Struct({ presses: Schema.Int });

const init = () => ({ presses: 0 });

const props = Schema.Struct({
  title: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
  actionIcon: Schema.optional(Schema.String),
  card: Schema.optional(Schema.Boolean),
  narrow: Schema.optional(Schema.Boolean),
});

const chores = {
  title: "No chores tonight",
  message: "Chores you add for the evening show up here.",
  icon: "circle-check",
  action: "Add chore",
};

const recipes = {
  title: "No recipes match",
  message: "Try a shorter word or clear the search.",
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

export const emptyStateExamples = {
  gallery: { props: {} },
  titleOnly: { props: { title: "No reminders due" } },
  message: { props: recipes },
  icon: {
    props: {
      title: "No events today",
      message: "Events from shared calendars show up here.",
      icon: "calendar",
    },
  },
  everything: { props: chores },
  search: { props: { ...recipes, icon: "search", action: "Clear search" } },
  card: { props: { ...chores, actionIcon: "plus", card: true } },
  long: { props: long },
  unbroken: { props: unbroken },
} as const;

const sample = (
  h: Html.H<typeof Message.Type>,
  { title, message, icon, action, actionIcon, card, narrow }: typeof props.Type,
) => {
  const state = EmptyState(h, {
    title: title ?? "",
    message: message || undefined,
    icon: iconGlyphs.get(icon ?? ""),
    action: action
      ? Button(h, {
          label: action,
          icon: iconGlyphs.get(actionIcon ?? ""),
          onPress: Message.PressedAction(),
        })
      : undefined,
  });

  const content = card ? Card(h, { children: [state] }) : state;

  if (narrow) return h.div.class("mx-auto w-full min-w-0 max-w-80").children(content);

  if (card) return h.div.class("mx-auto w-full min-w-0 max-w-104").children(content);

  return state;
};

const gallery = (h: Html.H<typeof Message.Type>) => {
  const { titleOnly, message, icon, search, card, long, unbroken } = emptyStateExamples;

  const group = (title: string, ...examples: ReadonlyArray<typeof props.Type>) =>
    h.div
      .class("grid min-w-0 gap-3")
      .children(
        Heading(h, { level: 3, children: [title] }),
        h.div
          .class(
            examples.length === 3
              ? "grid min-w-0 items-start gap-4 @3xl:grid-cols-3"
              : "grid min-w-0 items-start gap-4 @2xl:grid-cols-2",
          )
          .children(...examples.map((example) => sample(h, example))),
      );

  return h.div
    .class("@container mx-auto grid w-full max-w-304 grid-cols-1 gap-6")
    .children(
      group("Essential content", titleOnly.props, message.props, icon.props),
      group("Actions and surfaces", search.props, card.props),
      group("Long labels and unbroken words", long.props, unbroken.props),
    );
};

export const EmptyStateExample = Html.component({
  name: "EmptyStateExample",
  props,
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedAction: ($) => $.evolve({ presses: $.model.presses + 1 }),
  },
  view: (h, { presses }) => {
    const all = h.props.title === undefined;

    return h.div
      .class("grid min-w-0 grid-cols-1 gap-5", !all && "p-4")
      .children(
        all ? gallery(h) : sample(h, h.props),
        h.output.class("text-caption text-muted").children(`Presses: ${presses}`),
      );
  },
});

export const EmptyStateCases = Case.make(EmptyStateExample, emptyStateExamples);

export const showcase: Showcase = {
  group: "Feedback",
  name: "Empty state",
  component: EmptyStateExample,
};
