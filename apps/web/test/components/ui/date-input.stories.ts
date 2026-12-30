import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  DateInputCases,
  DateInputExample,
  dateInputExampleProps,
  DateInputShowcase,
} from "./date-input.cases.ts";

const locales = ["en-US", "en-GB", "ar-EG"] as const;

const todays = ["2026-12-22", "2026-08-15", "2028-02-29"] as const;

const storyToday = (value: string | undefined): (typeof todays)[number] =>
  todays.find((today) => today === value) ?? "2026-12-22";

const storyLocale = (value: string | undefined): (typeof locales)[number] =>
  locales.find((locale) => locale === value) ?? "en-US";

const DateInputStory = Html.component({
  name: "DateInputStory",
  props: Schema.Struct({
    ...dateInputExampleProps.fields,
    label: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return DateInputShowcase(h, {});

    const { gallery: _, label, locale, today, ...props } = h.props;

    return DateInputExample(h, {
      props: {
        ...props,
        label: label ?? "Party date",
        locale: storyLocale(locale),
        today: storyToday(today),
      },
    });
  },
});

const gallery = { gallery: true };

const filled = fromCase(DateInputCases.filled);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Date Input",
  component: componentStory(DateInputStory, { target: DateInputExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}`,
      presets: {
        Gallery: gallery,
        Playground: filled.args,
        Filled: filled.args,
        Empty: fromCase(DateInputCases.empty).args,
        Hint: fromCase(DateInputCases.hint).args,
        Error: fromCase(DateInputCases.error).args,
        Disabled: fromCase(DateInputCases.disabled).args,
        Optional: fromCase(DateInputCases.optional).args,
        Limits: fromCase(DateInputCases.limits).args,
        "Date range": fromCase(DateInputCases.pair).args,
        "Right to left": fromCase(DateInputCases.rightToLeft).args,
        "Six-week month": fromCase(DateInputCases.sixWeeks).args,
        "Leap day": fromCase(DateInputCases.leapDay).args,
        "British locale": fromCase(DateInputCases.british).args,
        "Invalid stored value": fromCase(DateInputCases.unreadable).args,
        "Long label": fromCase(DateInputCases.narrow).args,
        "Form validation": fromCase(DateInputCases.form).args,
        Dialog: fromCase(DateInputCases.dialog).args,
        Sheet: fromCase(DateInputCases.sheet).args,
        "Low in dialog": fromCase(DateInputCases.lowInDialog).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    today: {
      control: "select",
      options: todays,
      if: example,
    },
    min: { control: "text", if: example },
    max: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    locale: { control: "select", options: locales, if: example },
    required: { control: "boolean", if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    opener: { control: "text", if: example },
    layout: {
      control: "select",
      options: ["field", "narrow", "pair", "rtl", "form", "dialog", "sheet", "lowDialog"],
      if: example,
    },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const DateInput: StoryObj = {};
