import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SheetCases, sheetKinds } from "./sheet.cases.ts";

const details = fromCase(SheetCases.details);

const meta: Meta = {
  title: "Library/Overlays/Sheet",
  component: componentStory(details.component),
  args: details.args,
  argTypes: { kind: { control: "select", options: sheetKinds } },
};

export default meta;

/** Choose the content with Controls, then open it. */
export const Sheet: StoryObj = {};
