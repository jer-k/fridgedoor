import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { LibraryCases } from "./library.cases.ts";

const overview = fromCase(LibraryCases.overview);

const meta: Meta = {
  title: "Library/Overview",
  component: componentStory(overview.component),
  args: overview.args,
};

export default meta;

/** Foundations and every component's variants and states on one page. */
export const Overview: StoryObj = {};
