import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { PageHeaderCases } from "./page-header.cases.ts";

const twoActions = fromCase(PageHeaderCases.twoActions);

const meta: Meta = {
  title: "Library/Layout/Page header",
  component: componentStory(twoActions.component),
  args: twoActions.args,
  argTypes: {
    title: { control: "text" },
    subtitle: { control: "text" },
    secondaryAction: { control: "text" },
    primaryAction: { control: "text" },
    focusable: { control: "boolean" },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Change the name, subtitle and actions with Controls. */
export const PageHeader: StoryObj = {};
