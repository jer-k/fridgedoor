import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { ListRowCases, ListRowExample, ListRowShowcase, listScenarios } from "./list-row.cases.ts";

const ListRowStory = Html.component({
  name: "ListRowStory",
  props: Schema.Struct({
    scenario: Schema.optional(Schema.Literals(listScenarios)),
    narrow: Schema.optional(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.props.gallery === true
      ? ListRowShowcase(h, {})
      : ListRowExample(h, {
          props: { scenario: h.props.scenario ?? "pressable", narrow: h.props.narrow },
        }),
});

const pressable = fromCase(ListRowCases.pressable);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/List Row",
  component: componentStory(ListRowStory, { target: ListRowExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) =>
        `${String(args["preset"])}:${String(args["scenario"])}:${String(args["narrow"])}`,
      presets: {
        Gallery: gallery,
        Playground: pressable.args,
        "Plain rows": fromCase(ListRowCases.plain).args,
        "Leading and trailing": fromCase(ListRowCases.adorned).args,
        Pressable: pressable.args,
        "Single row": fromCase(ListRowCases.single).args,
        "Long text": fromCase(ListRowCases.long).args,
        "Wide trailing content": fromCase(ListRowCases.wide).args,
        "Card section": fromCase(ListRowCases.tonight).args,
      },
    },
  },
  argTypes: {
    scenario: { control: "select", options: listScenarios, if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const ListRow: StoryObj = {};
