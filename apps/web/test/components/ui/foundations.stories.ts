import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { FoundationCases } from "./docs/foundations.cases.ts";

const overview = fromCase(FoundationCases.overview);

const meta: Meta = {
  title: "Library/Foundations",
  component: componentStory(overview.component),
  args: overview.args,
};

export default meta;

export const Foundations: StoryObj = { tags: ["!dev"] };
