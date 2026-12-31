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
  dateNavigatorExampleProps,
  DateNavigatorCases,
  DateNavigatorExample,
} from "./date-navigator.cases.ts";

const examples = {
  "Meals · week": fromCase(DateNavigatorCases.week).args,
  "Calendar · day": fromCase(DateNavigatorCases.day).args,
  "Calendar · month": fromCase(DateNavigatorCases.month).args,
  "Waiting for date": fromCase(DateNavigatorCases.loading).args,
  "Right to left": fromCase(DateNavigatorCases.rtl).args,
};

const DateNavigatorStory = Html.component({
  name: "DateNavigatorStory",
  props: Schema.Struct({
    ...dateNavigatorExampleProps.fields,
    previousRange: Schema.optionalKey(dateNavigatorExampleProps.fields.previousRange),
    todayRange: Schema.optionalKey(dateNavigatorExampleProps.fields.todayRange),
    nextRange: Schema.optionalKey(dateNavigatorExampleProps.fields.nextRange),
    previousLabel: Schema.optionalKey(dateNavigatorExampleProps.fields.previousLabel),
    nextLabel: Schema.optionalKey(dateNavigatorExampleProps.fields.nextLabel),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, ...props } = h.props;

    if (!gallery)
      return h.div
        .class("mx-auto w-full max-w-180 min-w-0")
        .children(DateNavigatorExample(h, { props: { ...examples["Meals · week"], ...props } }));

    return h.div
      .class(
        "mx-auto grid w-full max-w-[94rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,40rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, example]) =>
          h.section
            .key(title)
            .class("grid w-full max-w-180 min-w-0 grid-cols-1 gap-3 justify-self-center")
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              DateNavigatorExample(h, { key: title, props: example }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Date Navigator",
  component: componentStory(DateNavigatorStory, { target: DateNavigatorExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "previousRange",
        "todayRange",
        "nextRange",
        "previousLabel",
        "nextLabel",
        "todayLabel",
        "jumpToDate",
        "loading",
        "unavailable",
        "direction",
      ],
    },
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        ...examples,
        "Start boundary": fromCase(DateNavigatorCases.boundary).args,
        "End boundary": fromCase(DateNavigatorCases.end).args,
      },
    },
  },
  argTypes: {
    previousRange: { name: "Previous range", control: "text", if: example },
    todayRange: { name: "Current range", control: "text", if: example },
    nextRange: { name: "Next range", control: "text", if: example },
    previousLabel: { name: "Previous button label", control: "text", if: example },
    nextLabel: { name: "Next button label", control: "text", if: example },
    todayLabel: { name: "Today button label", control: "text", if: example },
    jumpToDate: { name: "Show Jump to date", control: "boolean", if: example },
    loading: { control: "boolean", if: example },
    unavailable: { name: "Disable navigation", control: "boolean", if: example },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: example },
    density: { table: { disable: true }, control: false },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const DateNavigator: StoryObj = {};
