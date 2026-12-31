import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import { eventCardExampleProps, EventCardCases, EventCardExample } from "./event-card.cases.ts";

const timed = fromCase(EventCardCases["timed-review"]).args;

const rtl = fromCase(EventCardCases.rtl).args;

const examples = {
  Timed: timed,
  "All day": { ...fromCase(EventCardCases["all-day-single"]).args, title: "Science fair" },
  "All-day range": { ...fromCase(EventCardCases["all-day"]).args, title: "Summer camp" },
  Unowned: fromCase(EventCardCases.unowned).args,
  "Owner unknown": fromCase(EventCardCases["owner-absent"]).args,
  Overnight: fromCase(EventCardCases.overnight).args,
  "Clock change": fromCase(EventCardCases["clock-change"]).args,
  "Single instant": { ...fromCase(EventCardCases["single-instant"]).args, title: "Check-in" },
  "Half-hour offset": {
    ...timed,
    title: "Library night in St. John’s",
    timeZone: fromCase(EventCardCases["fractional-offset"]).args.timeZone,
  },
  "Right to left": { ...rtl, note: "أحضر بطاقة المكتبة.\nالتقِ بالعائلة بجوار مكتب الاستعارة." },
};

const EventCardStory = Html.component({
  name: "EventCardStory",
  props: Schema.Struct({
    ...eventCardExampleProps.fields,
    occurrence: Schema.optionalKey(eventCardExampleProps.fields.occurrence),
    timeZone: Schema.optionalKey(eventCardExampleProps.fields.timeZone),
    locale: Schema.optionalKey(eventCardExampleProps.fields.locale),
    direction: Schema.optionalKey(eventCardExampleProps.fields.direction),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { occurrence, timeZone, locale, direction, ...rest } = h.props;

    const render = (props: typeof eventCardExampleProps.Type) => {
      const title = (props.title ?? props.occurrence.event.title).trim() || "Untitled event";

      return h.section
        .key(title)
        .attr("dir", props.direction)
        .class("mx-auto grid w-full max-w-2xl min-w-0 grid-cols-1 gap-3")
        .children(
          Heading(h, { level: 2, size: "subtitle", children: [title] }),
          EventCardExample(h, { key: title, props }),
        );
    };

    if (occurrence && timeZone && locale && direction)
      return render({ ...rest, occurrence, timeZone, locale, direction });

    return h.div
      .class(
        "mx-auto grid w-full max-w-[93rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-6",
      )
      .children(Object.values(examples).map(render));
  },
});

const gallery = {};

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Event Card",
  component: componentStory(EventCardStory, { target: EventCardExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "title",
        "location",
        "note",
        "ownerName",
        "calendarName",
        "timeZone",
        "locale",
        "direction",
      ],
    },
    effect: {
      key: (args) => String(args["preset"]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    occurrence: { table: { disable: true } },
    title: { name: "Event title", control: "text", if: example },
    location: { control: "text", if: example },
    note: { control: "text", if: example },
    ownerName: { name: "Owner name", control: "text", if: example },
    calendarName: { name: "Calendar name", control: "text", if: example },
    timeZone: {
      name: "Display time zone",
      control: "select",
      options: [
        "America/Los_Angeles",
        "America/St_Johns",
        "Europe/Paris",
        "Asia/Tokyo",
        "Asia/Kathmandu",
        "UTC",
      ],
      if: example,
    },
    locale: {
      control: "select",
      options: ["en-US", "en-GB", "fr-FR", "ar"],
      if: example,
    },
    owner: { table: { disable: true } },
    unknownOwnerLabel: { table: { disable: true } },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: example },
    density: { table: { disable: true } },
  },
};

export default meta;

export const EventCard: StoryObj = {};
