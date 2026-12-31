import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import {
  UpNextCardCases as cases,
  UpNextCardExample,
  UpNextExampleProps,
  upcomingCard,
} from "./up-next-card.cases.ts";

const examples = {
  Upcoming: fromCase(cases.upcoming).args,
  "Illustrated wall": fromCase(cases.illustrated).args,
  "Under a minute": fromCase(cases.imminent).args,
  "Happening now": fromCase(cases.ongoing).args,
  "Starting now": fromCase(cases.instant).args,
  Ended: fromCase(cases.ended).args,
  Overnight: fromCase(cases.overnight).args,
  "Clock change": fromCase(cases["fall-back"]).args,
  "Long title": fromCase(cases["long-title"]).args,
};

const UpNextStory = Html.component({
  name: "UpNextStory",
  props: Schema.Struct({
    gallery: Schema.optional(Schema.Boolean),
    event: Schema.optionalKey(UpNextExampleProps.fields.event),
    minutesFromStart: Schema.optionalKey(Schema.Finite),
    locale: Schema.optionalKey(Schema.String),
    timeZone: Schema.optionalKey(Schema.String),
    showOwner: Schema.optionalKey(Schema.Boolean),
    illustrated: Schema.optionalKey(Schema.Boolean),
    showAction: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (!h.props.gallery)
      return h.div
        .class("mx-auto max-w-[48rem] min-w-0")
        .children(UpNextCardExample(h, { props: { ...upcomingCard, ...h.props } }));

    return h.div
      .class(
        "mx-auto grid max-w-[96rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, props]) =>
          h.section
            .key(title)
            .class("grid min-w-0 grid-cols-1 gap-3")
            .attr("aria-label", title)
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              UpNextCardExample(h, { key: title, props }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Up Next Card",
  component: componentStory(UpNextStory, { target: UpNextCardExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "event",
        "minutesFromStart",
        "showOwner",
        "showAction",
        "illustrated",
        "locale",
        "timeZone",
      ],
    },
    effect: { presets: { Gallery: gallery, ...examples }, key: (args) => JSON.stringify(args) },
  },
  argTypes: {
    event: { control: "select", options: UpNextExampleProps.fields.event.literals, if: individual },
    minutesFromStart: {
      description: "Minutes before (negative) or after the event starts.",
      control: { type: "range", min: -120, max: 120, step: 0.5 },
      if: individual,
    },
    showOwner: { control: "boolean", if: individual },
    showAction: { name: "Event details", control: "boolean", if: individual },
    illustrated: { control: "boolean", if: individual },
    locale: { control: "select", options: ["en-US", "en-GB", "fr-FR"], if: individual },
    timeZone: {
      control: "select",
      options: ["America/Los_Angeles", "UTC", "Europe/Paris"],
      if: individual,
    },
  },
};

export default meta;

export const UpNextCard: StoryObj = {};
