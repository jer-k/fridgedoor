import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { MenuCases, MenuExample, menuKinds, menuLabels } from "./menu.cases.ts";

const MenuStory = Html.component({
  name: "MenuStory",
  props: Schema.Struct({
    kind: Schema.optional(Schema.Literals(menuKinds)),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    MenuExample(h, { props: h.props.gallery === true ? {} : { kind: h.props.kind ?? "plain" } }),
});

const plain = fromCase(MenuCases.plain);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Menu",
  component: componentStory(MenuStory, { target: MenuExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["kind"])}`,
      presets: {
        Gallery: gallery,
        Playground: plain.args,
        [menuLabels.plain]: plain.args,
        [menuLabels.icons]: fromCase(MenuCases.icons).args,
        [menuLabels.danger]: fromCase(MenuCases.danger).args,
        [menuLabels.disabled]: fromCase(MenuCases.disabled).args,
        [menuLabels.groups]: fromCase(MenuCases.groups).args,
        [menuLabels.choices]: fromCase(MenuCases.choices).args,
        [menuLabels.mixed]: fromCase(MenuCases.mixed).args,
        [menuLabels.choicePair]: fromCase(MenuCases.choicePair).args,
        [menuLabels.twenty]: fromCase(MenuCases.twenty).args,
        [menuLabels.long]: fromCase(MenuCases.long).args,
        [menuLabels.edge]: fromCase(MenuCases.edge).args,
        [menuLabels.rows]: fromCase(MenuCases.rows).args,
        [menuLabels.dialog]: fromCase(MenuCases.dialog).args,
        [menuLabels.remove]: fromCase(MenuCases.remove).args,
        [menuLabels.live]: fromCase(MenuCases.live).args,
      },
    },
  },
  argTypes: {
    kind: { control: "select", options: menuKinds, if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Menu: StoryObj = {};
