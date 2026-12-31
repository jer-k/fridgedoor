import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  CalendarPagerCases,
  CalendarPagerExample,
  calendarPagerExampleProps,
} from "./calendar-pager.cases.ts";

const examples = {
  Months: fromCase(CalendarPagerCases.months).args,
  "Right to left": fromCase(CalendarPagerCases.rtl).args,
  "Native schedule scrolling": fromCase(CalendarPagerCases["native-scroller"]).args,
  "Held period": fromCase(CalendarPagerCases["held-period"]).args,
};

const CalendarPagerStory = Html.component({
  name: "CalendarPagerStory",
  props: Schema.Struct({
    direction: Schema.optionalKey(calendarPagerExampleProps.fields.direction),
    acceptRequests: Schema.optionalKey(Schema.Boolean),
    nativeScroller: Schema.optionalKey(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, ...props } = h.props;

    if (!gallery) return CalendarPagerExample(h, { props: { ...examples.Months, ...props } });

    return h.div
      .class("grid min-inline-0 grid-cols-1 items-start gap-6 xl:grid-cols-2")
      .children(
        Object.entries(examples).map(([title, props]) =>
          CalendarPagerExample(h, { key: title, props: { ...props, galleryTitle: title } }),
        ),
      );
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Calendar Pager",
  component: componentStory(CalendarPagerStory, { target: CalendarPagerExample }),
  args: gallery,
  parameters: {
    controls: { include: ["preset", "direction", "acceptRequests", "nativeScroller"] },
    effect: {
      key: (args) => String(args["preset"]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: example },
    acceptRequests: { name: "Accept pager requests", control: "boolean", if: example },
    nativeScroller: { name: "Native schedule scrolling", control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const CalendarPager: StoryObj = {};
