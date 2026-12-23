import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DialogCases, dialogKinds } from "./dialog.cases.ts";

const short = fromCase(DialogCases.short);

const meta: Meta = {
  title: "Library/Overlays/Dialog",
  component: componentStory(short.component),
  args: short.args,
  argTypes: { kind: { control: "select", options: dialogKinds } },
};

export default meta;

/** Choose the content with Controls, then open it. */
export const Dialog: StoryObj = {};
