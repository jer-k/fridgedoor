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
  miniMonthExampleProps,
  OrchardMiniMonthCases,
  OrchardMiniMonthExample,
} from "./mini-month.cases.ts";

const examples = {
  "Everyday month": fromCase(OrchardMiniMonthCases.normal).args,
  "Scheduled days": fromCase(OrchardMiniMonthCases["busy-days"]).args,
  "Today and selected": fromCase(OrchardMiniMonthCases.today).args,
  "Embedded dialog": fromCase(OrchardMiniMonthCases.embedded).args,
  "French · Monday first": fromCase(OrchardMiniMonthCases.french).args,
  "Arabic · right to left": fromCase(OrchardMiniMonthCases.rtl).args,
  "Earliest month": fromCase(OrchardMiniMonthCases["first-month"]).args,
  "Latest month": fromCase(OrchardMiniMonthCases["last-month"]).args,
};

const storyFrame =
  "box-border w-full min-w-0 max-[334px]:-mx-[8px] max-[334px]:w-[calc(100%+16px)]";

const MiniMonthStory = Html.component({
  name: "MiniMonthStory",
  props: Schema.Struct({
    ...miniMonthExampleProps.fields,
    month: Schema.optionalKey(miniMonthExampleProps.fields.month),
    zone: Schema.optionalKey(miniMonthExampleProps.fields.zone),
    now: Schema.optionalKey(miniMonthExampleProps.fields.now),
    locale: Schema.optionalKey(miniMonthExampleProps.fields.locale),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, ...props } = h.props;

    if (gallery)
      return h.div
        .class(
          `${storyFrame} mx-auto grid max-w-[96rem] grid-cols-[repeat(auto-fit,minmax(min(100%,30rem),1fr))] items-start gap-6`,
        )
        .children(
          Object.entries(examples).map(([title, props]) =>
            h.section
              .key(title)
              .class("mx-auto grid w-full min-w-0 max-w-[23em] grid-cols-1 gap-3")
              .style({ fontSize: "var(--fd-orchard-text-size)" })
              .children(
                Heading(h, { level: 2, size: "subtitle", children: [title] }),
                OrchardMiniMonthExample(h, { key: title, props }),
              ),
          ),
        );

    return h.div
      .class(`${storyFrame} mx-auto grid justify-items-center`)
      .children(OrchardMiniMonthExample(h, { props: { ...examples["Everyday month"], ...props } }));
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Mini Month",
  component: componentStory(MiniMonthStory, { target: OrchardMiniMonthExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "month",
        "selectedDay",
        "busyDays",
        "locale",
        "weekStartsOn",
        "direction",
        "layout",
      ],
    },
    effect: {
      key: (args) => JSON.stringify([args["preset"], args["month"], args["selectedDay"]]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    month: { control: "text", if: individual },
    selectedDay: { name: "Starting selected day", control: "text", if: individual },
    busyDays: { name: "Scheduled days", control: "object", if: individual },
    locale: {
      control: "select",
      options: ["en-US", "en-GB", "fr-FR", "ar-EG"],
      if: individual,
    },
    weekStartsOn: {
      name: "Week starts on",
      control: "inline-radio",
      options: [0, 1, 6],
      if: individual,
    },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: individual },
    layout: { control: "inline-radio", options: ["card", "embedded"], if: individual },
    zone: { table: { disable: true } },
    now: { table: { disable: true } },
    labels: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const MiniMonth: StoryObj = {};
