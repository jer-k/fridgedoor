import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { pageWidths } from "../../../src/components/ui/page.ts";
import { pageExampleProps, PageCases, PageExample, PageShowcase } from "./page.cases.ts";

const full = fromCase(PageCases.full);

const PageStory = Html.component({
  name: "PageStory",
  props: Schema.Struct({
    ...pageExampleProps.fields,
    title: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return PageShowcase(h, {});

    const { gallery: _, title, ...props } = h.props;

    return PageExample(h, { props: { ...props, title: title ?? "Meals" } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Page",
  component: componentStory(PageStory, { target: PageExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["title"])}`,
      presets: {
        Gallery: gallery,
        Playground: full.args,
        "Full width": full.args,
        "Reading width": fromCase(PageCases.reading).args,
        "First section omitted": fromCase(PageCases.leftOut).args,
        "Wide schedule": fromCase(PageCases.wide).args,
        "Long text in 320px": fromCase(PageCases.long).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: example },
    width: { control: "radio", options: pageWidths, if: example },
    dinner: { control: "boolean", if: example },
    wide: { control: "boolean", if: example },
    long: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Page: StoryObj = {};
