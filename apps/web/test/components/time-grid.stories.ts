import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html, HtmlSubscription } from "effect/ui/html";
import { compactCalendarMedia } from "../../src/calendar/time-views.ts";
import { Heading } from "#components/ui/heading";
import { OrchardTimeGridCases, TimeGridExample, timeGridExampleProps } from "./time-grid.cases.ts";

const week = fromCase(OrchardTimeGridCases.week);

const galleryExamples = {
  "Calendar week": fromCase(OrchardTimeGridCases["calendar-week"]).args,
  "Calendar day": fromCase(OrchardTimeGridCases["compact-day"]).args,
  "Three-day wall week": fromCase(OrchardTimeGridCases["narrow-week-wall"]).args,
  "Spring forward": fromCase(OrchardTimeGridCases["spring-forward"]).args,
};

const presets = {
  ...galleryExamples,
  "Scrollable week": week.args,
  "Three days": fromCase(OrchardTimeGridCases.narrow).args,
  "Busy day": fromCase(OrchardTimeGridCases.day).args,
  "Editable events": fromCase(OrchardTimeGridCases["resize-week"]).args,
};

const ChangedCalendarWidth = Schema.TaggedStruct("ChangedCalendarWidth", {
  compact: Schema.Boolean,
});

const TimeGridStory = Html.component({
  name: "TimeGridStory",
  props: Schema.Struct({
    ...timeGridExampleProps.fields,
    occurrences: Schema.optionalKey(timeGridExampleProps.fields.occurrences),
    zone: Schema.optionalKey(timeGridExampleProps.fields.zone),
    locale: Schema.optionalKey(timeGridExampleProps.fields.locale),
    view: Schema.optionalKey(timeGridExampleProps.fields.view),
    startDay: Schema.optionalKey(timeGridExampleProps.fields.startDay),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Boolean,
  message: ChangedCalendarWidth,
}).make({
  init: () => false,
  update: (_, { compact }) => compact,
  subscriptions: () => [
    HtmlSubscription.onMediaQuery(compactCalendarMedia, (compact) =>
      ChangedCalendarWidth.make({ compact }),
    ),
  ],
  view: (h, compact) => {
    const { gallery, ...props } = h.props;

    const schedule = (example: typeof timeGridExampleProps.Type) =>
      compact && example.pagedSchedule && example.view === "week" && example.dayCount === undefined
        ? { ...example, dayCount: 3, startDay: "2026-10-13" }
        : example;

    if (!gallery) return TimeGridExample(h, { props: schedule({ ...week.args, ...props }) });

    return h.div.class("mx-auto grid max-w-[105rem] grid-cols-1 gap-8").children(
      Object.entries(galleryExamples).map(([title, example]) =>
        h.div
          .key(title)
          .class("grid min-w-0 grid-cols-1 gap-3")
          .children(
            Heading(h, { level: 2, size: "subtitle", children: [title] }),
            h.div.class(example.density === "wall" && "w-full max-w-[20rem]").children(
              TimeGridExample(h, {
                key: title,
                props: {
                  ...schedule(example),
                  labels: { grid: title, scroll: title + " schedule" },
                },
              }),
            ),
          ),
      ),
    );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Time Grid",
  component: componentStory(TimeGridStory, { target: TimeGridExample }),
  args: gallery,
  parameters: {
    controls: { include: ["preset", "dayCount", "slotMinutes", "maxAllDayLanes", "showToolbar"] },
    effect: {
      presets: {
        Gallery: gallery,
        ...Object.fromEntries(
          Object.entries(presets).map(([title, props]) => [
            title,
            {
              ...(title !== "Calendar week" && { dayCount: props.view === "week" ? 7 : 1 }),
              slotMinutes: 30,
              maxAllDayLanes: 2,
              ...props,
            },
          ]),
        ),
      },
      layer: week.layer,
      key: (args) => JSON.stringify(args),
    },
  },
  argTypes: {
    dayCount: { control: { type: "number", min: 1, max: 7, step: 1 }, if: individual },
    slotMinutes: { control: "inline-radio", options: [15, 30, 60], if: individual },
    maxAllDayLanes: { control: { type: "number", min: 0, max: 4, step: 1 }, if: individual },
    showToolbar: { name: "Show toolbar action", control: "boolean", if: individual },
  },
};

export default meta;

export const TimeGrid: StoryObj = {};
