import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  ToolbarCases,
  ToolbarExample,
  toolbarExampleProps,
  toolbarExamples,
  ToolbarShowcase,
} from "./toolbar.cases.ts";

const calendar = fromCase(ToolbarCases.startAndEnd);

const presets = {
  Gallery: {},
  Playground: calendar.args,
  "Start only": fromCase(ToolbarCases.startOnly).args,
  "Start and end": calendar.args,
  "End only": fromCase(ToolbarCases.endOnly).args,
  "Conditional Add absent": fromCase(ToolbarCases.withoutAdd).args,
  "Wrap at 320px": fromCase(ToolbarCases.narrow).args,
  "Many controls": fromCase(ToolbarCases.many).args,
  "Long labels": fromCase(ToolbarCases.long).args,
  "Right to left": fromCase(ToolbarCases.rtl).args,
};

const ToolbarStory = Html.component({
  name: "ToolbarStory",
  props: Schema.Struct({
    ...toolbarExampleProps.fields,
    label: Schema.optional(toolbarExampleProps.fields.label),
    start: Schema.optional(toolbarExampleProps.fields.start),
    end: Schema.optional(toolbarExampleProps.fields.end),
    preset: Schema.Literals(Object.keys(presets)),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.preset === "Gallery") return ToolbarShowcase(h, {});

    const defaults = toolbarExamples.startAndEnd.props;

    const {
      preset: _,
      label = defaults.label,
      start = defaults.start,
      end = defaults.end,
      ...props
    } = h.props;

    return ToolbarExample(h, { props: { ...props, label, start, end } });
  },
});

const example = { arg: "label", exists: true };

const meta: Meta = {
  title: "App/Components/UI/Toolbar",
  component: componentStory(ToolbarStory, { target: ToolbarExample }),
  args: { preset: "Gallery" },
  argTypes: {
    label: { control: "text", if: example },
    steps: { control: "boolean", if: example },
    start: { control: "object", if: example },
    end: { control: "object", if: example },
    viewSwitch: { control: "boolean", if: example },
    canAdd: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    embedded: { table: { disable: true } },
  },
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets,
    },
  },
};

export default meta;

export const Toolbar: StoryObj = {};
