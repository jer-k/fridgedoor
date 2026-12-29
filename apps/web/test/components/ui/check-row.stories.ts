import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import {
  CheckRowCases,
  CheckRowExample,
  checkRowExampleProps,
  CheckRowShowcase,
} from "./check-row.cases.ts";

const CheckRowStory = Html.component({
  name: "CheckRowStory",
  props: Schema.Struct({
    ...checkRowExampleProps.fields,
    fixture: Schema.Literals(["gallery", ...checkRowExampleProps.fields.fixture.literals]),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { fixture, ...props } = h.props;

    return fixture === "gallery"
      ? CheckRowShowcase(h, {})
      : CheckRowExample(h, { props: { ...props, fixture } });
  },
});

const gallery = { fixture: "gallery" };

const singleRow = { arg: "fixture", eq: "one" };

const example = { arg: "fixture", neq: "gallery" };

const meta: Meta = {
  title: "App/Components/UI/Check Row",
  component: componentStory(CheckRowStory, { target: CheckRowExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["checked"])}`,
      presets: {
        Gallery: gallery,
        Playground: fromCase(CheckRowCases.one).args,
        Checked: fromCase(CheckRowCases.checked).args,
        "Detail beside": fromCase(CheckRowCases.beside).args,
        Late: fromCase(CheckRowCases.late).args,
        Saving: fromCase(CheckRowCases.saving).args,
        Skipped: fromCase(CheckRowCases.skipped).args,
        "Move button": fromCase(CheckRowCases.move).args,
        "Multiline title": fromCase(CheckRowCases.multiline).args,
        "Right to left": fromCase(CheckRowCases.rtl).args,
        Chores: fromCase(CheckRowCases.chores).args,
        "List items": fromCase(CheckRowCases.items).args,
        "By aisle": fromCase(CheckRowCases.aisle).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: singleRow },
    detail: { control: "text", if: singleRow },
    state: { control: "text", if: singleRow },
    warning: { control: "boolean", if: singleRow },
    checked: { control: "boolean", if: singleRow },
    loading: { control: "boolean", if: singleRow },
    disabled: { control: "boolean", if: singleRow },
    detailBeside: { control: "boolean", if: example },
    moveButton: { control: "boolean", if: singleRow },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    fixture: { table: { disable: true } },
    embedded: { table: { disable: true } },
  },
};

export default meta;

export const CheckRow: StoryObj = {};
