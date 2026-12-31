import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  TabsCases,
  TabsExample,
  tabsExampleProps,
  tabsExamples,
  TabsShowcase,
} from "./tabs.cases.ts";

const presets = {
  Gallery: {},
  Playground: fromCase(TabsCases.three).args,
  "Two tabs": fromCase(TabsCases.two).args,
  "Disabled tab": fromCase(TabsCases.disabled).args,
  Nested: fromCase(TabsCases.nested).args,
  "Action beside tabs": fromCase(TabsCases.action).args,
  "Action in 320px": fromCase(TabsCases.actionNarrow).args,
  "Action, right to left": fromCase(TabsCases.actionRtl).args,
  "Eight scrolling tabs": fromCase(TabsCases.eight).args,
  "Long labels": fromCase(TabsCases.long).args,
  "Card panel": fromCase(TabsCases.card).args,
  "Right to left": fromCase(TabsCases.rtl).args,
};

const TabsStory = Html.component({
  name: "TabsStory",
  props: Schema.Struct({
    ...tabsExampleProps.fields,
    label: Schema.optional(tabsExampleProps.fields.label),
    tabs: Schema.optional(tabsExampleProps.fields.tabs),
    preset: Schema.Literals(Object.keys(presets)),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.preset === "Gallery") return TabsShowcase(h, {});

    const defaults = tabsExamples.three.props;
    const { preset: _, label = defaults.label, tabs = defaults.tabs, ...props } = h.props;

    return TabsExample(h, { props: { ...props, label, tabs } });
  },
});

const example = { arg: "tabs", exists: true };

const meta: Meta = {
  title: "App/Components/UI/Tabs",
  component: componentStory(TabsStory, { target: TabsExample }),
  args: { preset: "Gallery" },
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets,
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    tabs: { control: "object", if: example },
    initial: { control: "text", if: example },
    nestedLabel: { control: "text", if: example },
    nestedTabs: { control: "object", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    action: { control: "boolean", if: example },
    card: { control: "boolean", if: example },
    reorder: { control: "boolean", if: example },
  },
};

export default meta;

export const Tabs: StoryObj = {};
