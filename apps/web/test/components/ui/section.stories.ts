import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  SectionCases,
  SectionExample,
  sectionExampleProps,
  sectionExamples,
  SectionShowcase,
} from "./section.cases.ts";

const SectionStory = Html.component({
  name: "SectionStory",
  props: Schema.Struct({
    ...sectionExampleProps.fields,
    title: Schema.optional(sectionExampleProps.fields.title),
    items: Schema.optional(sectionExampleProps.fields.items),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SectionShowcase(h, {});

    const defaults = sectionExamples.both.props;
    const { gallery: _, title = defaults.title, items = defaults.items, ...props } = h.props;

    return SectionExample(h, { props: { ...props, title, items } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Section",
  component: componentStory(SectionStory, { target: SectionExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: fromCase(SectionCases.both).args,
        "Heading only": fromCase(SectionCases.title).args,
        "With detail": fromCase(SectionCases.detail).args,
        "With action": fromCase(SectionCases.action).args,
        "Completed chores": fromCase(SectionCases.chores).args,
        "Right to left": fromCase(SectionCases.rtl).args,
        Narrow: fromCase(SectionCases.narrow).args,
        "Long title": fromCase(SectionCases.long).args,
        "Unbroken text": fromCase(SectionCases.unbroken).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: example },
    detail: { control: "text", if: example },
    headingLevel: { control: "select", options: [2, 3, 4, 5, 6], if: example },
    actionLabel: { control: "text", if: example },
    items: { control: "object", if: example },
    disclosure: { control: "boolean", if: example },
    rtl: { name: "Right to left", control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Section: StoryObj = {};
