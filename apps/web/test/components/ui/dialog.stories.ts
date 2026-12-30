import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DialogCases, playground } from "./dialog.cases.ts";

const short = fromCase(DialogCases.short);

const editing = { arg: "preset", eq: "Playground" };

const meta: Meta = {
  title: "App/Components/UI/Dialog",
  component: componentStory(short.component),
  args: {},
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: {},
        Playground: playground,
        "Short form": short.args,
        "Title reference": fromCase(DialogCases.titleRef).args,
        Description: fromCase(DialogCases.description).args,
        "Long form": fromCase(DialogCases.long).args,
        "Read only": fromCase(DialogCases.readOnly).args,
        "Long reading": fromCase(DialogCases.longText).args,
        "Long action labels": fromCase(DialogCases.longLabels).args,
        "Long title": fromCase(DialogCases.longTitle).args,
        "Unsaved changes": fromCase(DialogCases.refuses).args,
        "Nested dialog": fromCase(DialogCases.nested).args,
        "Separate trigger": fromCase(DialogCases.elsewhere).args,
        "Required field": fromCase(DialogCases.required).args,
        "Required last field": fromCase(DialogCases.requiredLast).args,
        "Empty after submit": fromCase(DialogCases.emptying).args,
      },
    },
  },
  argTypes: {
    kind: { table: { disable: true } },
    trigger: { name: "Trigger label", control: "text", if: editing },
    title: { control: "text", if: editing },
    description: { control: "text", if: editing },
    primary: { name: "Primary label", control: "text", if: editing },
    cancel: { name: "Cancel label", control: "text", if: editing },
  },
};

export default meta;

export const Dialog: StoryObj = {};
