/* oxlint-disable anti-slop/no-shape-in-symbol-names -- `shape` is Skeleton's public option name */
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { skeletonKinds } from "../../../src/components/ui/skeleton.ts";
import { SkeletonCases } from "./skeleton.cases.ts";

const rows = fromCase(SkeletonCases.card);

const meta: Meta = {
  title: "Library/Feedback/Skeleton",
  component: componentStory(rows.component),
  args: rows.args,
  argTypes: {
    label: { control: "text" },
    shape: { control: "radio", options: skeletonKinds },
    count: { control: { type: "number", min: 1, max: 20 } },
    card: { control: "boolean" },
    narrow: { control: "boolean" },
    swaps: { control: "boolean" },
  },
};

export default meta;

/** Change the shape and count with Controls. A block ignores the count. */
export const Skeleton: StoryObj = {};
