import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ConfirmDialogCases, confirmKinds } from "./confirm-dialog.cases.ts";

const remove = fromCase(ConfirmDialogCases.delete);

const meta: Meta = {
  title: "Library/Overlays/Confirm dialog",
  component: componentStory(remove.component),
  args: remove.args,
  argTypes: { kind: { control: "select", options: confirmKinds } },
};

export default meta;

/** Choose the question with Controls, then open it. */
export const ConfirmDialog: StoryObj = {};
