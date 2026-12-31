import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ConfirmDialogCases, playground } from "./confirm-dialog.cases.ts";

const remove = fromCase(ConfirmDialogCases.delete);

const editing = { arg: "preset", eq: "Playground" };

const meta: Meta = {
  title: "App/Components/UI/Confirm Dialog",
  component: componentStory(remove.component),
  args: {},
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: {},
        Playground: playground,
        "Danger action": remove.args,
        "Primary action": fromCase(ConfirmDialogCases.primary).args,
        "Pending work": fromCase(ConfirmDialogCases.pending).args,
        "Failed work and retry": fromCase(ConfirmDialogCases.failing).args,
        "Long text": fromCase(ConfirmDialogCases.long).args,
        "Long action labels": fromCase(ConfirmDialogCases.longLabels).args,
        "Over another dialog": fromCase(ConfirmDialogCases.nested).args,
        "Trigger removed": fromCase(ConfirmDialogCases.vanishing).args,
        "Separate trigger": fromCase(ConfirmDialogCases.elsewhere).args,
      },
    },
  },
  argTypes: {
    kind: { table: { disable: true } },
    title: { control: "text", if: editing },
    message: { control: "text", if: editing },
    confirm: { name: "Confirm label", control: "text", if: editing },
    cancel: { name: "Cancel label", control: "text", if: editing },
    tone: { control: "radio", options: ["danger", "primary"], if: editing },
  },
};

export default meta;

export const ConfirmDialog: StoryObj = {};
