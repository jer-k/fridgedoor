import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  PageHeaderCases,
  PageHeaderExample,
  pageHeaderExampleProps,
  PageHeaderShowcase,
} from "./page-header.cases.ts";

const PageHeaderStory = Html.component({
  name: "PageHeaderStory",
  props: Schema.Struct({
    ...pageHeaderExampleProps.fields,
    title: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return PageHeaderShowcase(h, {});

    const { gallery: _, title, ...props } = h.props;

    return PageHeaderExample(h, { props: { ...props, title: title ?? "Meals" } });
  },
});

const twoActions = fromCase(PageHeaderCases.twoActions);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Page Header",
  component: componentStory(PageHeaderStory, { target: PageHeaderExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) =>
        `${String(args["preset"])}:${String(args["title"])}:${String(args["primaryAction"])}`,
      presets: {
        Gallery: gallery,
        Playground: twoActions.args,
        "Title only": fromCase(PageHeaderCases.titleOnly).args,
        Subtitle: fromCase(PageHeaderCases.subtitle).args,
        "One action": fromCase(PageHeaderCases.oneAction).args,
        "Two actions": twoActions.args,
        Focusable: fromCase(PageHeaderCases.focusable).args,
        "Long title": fromCase(PageHeaderCases.long).args,
        "Long title in 320px": fromCase(PageHeaderCases.longNarrow).args,
        "Unbroken text in 320px": fromCase(PageHeaderCases.unbroken).args,
        "Long actions in 320px": fromCase(PageHeaderCases.longActions).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: example },
    subtitle: { control: "text", if: example },
    secondaryAction: { control: "text", if: example },
    primaryAction: { control: "text", if: example },
    focusable: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const PageHeader: StoryObj = {};
