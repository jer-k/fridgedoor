import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  TimeInputCases,
  TimeInputExample,
  timeInputExampleProps,
  TimeInputShowcase,
} from "./time-input.cases.ts";

const locales = ["en-US", "en-GB", "ar-EG"] as const;

const storyLocale = (value: string | undefined): (typeof locales)[number] =>
  locales.find((locale) => locale === value) ?? "en-US";

const TimeInputStory = Html.component({
  name: "TimeInputStory",
  props: Schema.Struct({
    ...timeInputExampleProps.fields,
    label: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return TimeInputShowcase(h, {});

    const { gallery: _, label, locale, ...props } = h.props;

    return TimeInputExample(h, {
      props: {
        ...props,
        label: label ?? "Dinner time",
        locale: storyLocale(locale),
      },
    });
  },
});

const gallery = { gallery: true };

const filled = fromCase(TimeInputCases.filled);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Time Input",
  component: componentStory(TimeInputStory, { target: TimeInputExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}`,
      presets: {
        Gallery: gallery,
        Playground: filled.args,
        Filled: filled.args,
        Empty: fromCase(TimeInputCases.empty).args,
        Hint: fromCase(TimeInputCases.hint).args,
        Error: fromCase(TimeInputCases.error).args,
        Disabled: fromCase(TimeInputCases.disabled).args,
        Optional: fromCase(TimeInputCases.optional).args,
        Required: fromCase(TimeInputCases.required).args,
        "24-hour clock": fromCase(TimeInputCases.british).args,
        "Empty 24-hour clock": fromCase(TimeInputCases.britishEmpty).args,
        "Odd minute": fromCase(TimeInputCases.oddMinute).args,
        Midnight: fromCase(TimeInputCases.midnight).args,
        Noon: fromCase(TimeInputCases.noon).args,
        "Imported seconds": fromCase(TimeInputCases.seconds).args,
        "Invalid stored value": fromCase(TimeInputCases.unreadable).args,
        "Time range": fromCase(TimeInputCases.pair).args,
        "Right to left": fromCase(TimeInputCases.rightToLeft).args,
        "Long label": fromCase(TimeInputCases.narrow).args,
        Form: fromCase(TimeInputCases.form).args,
        "Required form": fromCase(TimeInputCases.requiredForm).args,
        Dialog: fromCase(TimeInputCases.dialog).args,
        "Low in dialog": fromCase(TimeInputCases.lowInDialog).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    locale: { control: "select", options: locales, if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    required: { control: "boolean", if: example },
    opener: { control: "text", if: example },
    layout: {
      control: "select",
      options: ["field", "narrow", "pair", "rtl", "form", "dialog", "lowDialog"],
      if: example,
    },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const TimeInput: StoryObj = {};
