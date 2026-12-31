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
  monthGridExampleProps,
  MonthGridCases,
  MonthGridExample,
  MonthGridExampleCases,
} from "./month-grid.cases.ts";

const galleryExamples = {
  "Family calendar": fromCase(MonthGridExampleCases.responsive).args,
  "Schedule counts": fromCase(MonthGridExampleCases["responsive-narrow"]).args,
  "Chore progress": fromCase(MonthGridExampleCases.chores).args,
  "Busy overflow": fromCase(MonthGridExampleCases.overflow).args,
  "Empty month": fromCase(MonthGridExampleCases.empty).args,
};

const presets = {
  ...galleryExamples,
  "Loading counts": fromCase(MonthGridExampleCases.loading).args,
  "Right to left": fromCase(MonthGridExampleCases.rtl).args,
  "Week numbers": fromCase(MonthGridExampleCases["week-numbers"]).args,
};

const storyFrame = "box-border w-full min-w-0";

const MonthGridStory = Html.component({
  name: "MonthGridStory",
  props: Schema.Struct({
    ...monthGridExampleProps.fields,
    occurrences: Schema.optionalKey(monthGridExampleProps.fields.occurrences),
    zone: Schema.optionalKey(monthGridExampleProps.fields.zone),
    locale: Schema.optionalKey(monthGridExampleProps.fields.locale),
    now: Schema.optionalKey(monthGridExampleProps.fields.now),
    month: Schema.optionalKey(monthGridExampleProps.fields.month),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true)
      return h.div
        .class(`${storyFrame} mx-auto grid max-w-[90rem] grid-cols-1 items-start gap-8`)
        .children(
          Object.entries(galleryExamples).map(([title, props]) =>
            h.section
              .key(title)
              .attr("aria-label", title)
              .class("grid min-w-0 grid-cols-1 gap-3")
              .children(
                Heading(h, { level: 2, size: "subtitle", children: [title] }),
                MonthGridExample(h, { key: title, props }),
              ),
          ),
        );

    const { gallery: _gallery, ...props } = h.props;

    return h.div
      .class(`${storyFrame} mx-auto grid max-w-[90rem] justify-items-stretch`)
      .children(
        MonthGridExample(h, { props: { ...fromCase(MonthGridCases.empty).args, ...props } }),
      );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Month Grid",
  component: componentStory(MonthGridStory, { target: MonthGridExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "month",
        "selectedDay",
        "maxVisible",
        "showEventCounts",
        "showWeekNumbers",
        "direction",
        "responsiveSchedule",
        "progressState",
      ],
    },
    effect: {
      key: (args) => JSON.stringify(args),
      presets: { Gallery: gallery, ...presets },
      globalArgs: { density: "density" },
    },
  },
  argTypes: {
    month: { control: "text", if: individual },
    selectedDay: { name: "Starting selected day", control: "text", if: individual },
    maxVisible: {
      name: "Visible event lanes",
      control: { type: "range", min: 0, max: 5, step: 1 },
      if: individual,
    },
    showEventCounts: { name: "Show event counts", control: "boolean", if: individual },
    showWeekNumbers: { name: "Show week numbers", control: "boolean", if: individual },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: individual },
    responsiveSchedule: { name: "Responsive schedule", control: "boolean", if: individual },
    progressState: {
      name: "Chore progress",
      control: "inline-radio",
      options: [undefined, "ready", "loading", "failed"],
      if: individual,
    },
    occurrences: { table: { disable: true } },
    zone: { table: { disable: true } },
    locale: { table: { disable: true } },
    now: { table: { disable: true } },
    selectedOccurrence: { table: { disable: true } },
    labels: { table: { disable: true } },
    density: { table: { disable: true } },
    loadingEvents: { table: { disable: true } },
    frame: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const MonthGrid: StoryObj = {};
