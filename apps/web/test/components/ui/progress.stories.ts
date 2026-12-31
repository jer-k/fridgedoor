import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ProgressCases } from "./progress.cases.ts";

const gallery = fromCase(ProgressCases.gallery);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Progress",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: fromCase(ProgressCases.partly).args,
        Empty: fromCase(ProgressCases.empty).args,
        "Small positive value": fromCase(ProgressCases.tiny).args,
        "Nearly complete": fromCase(ProgressCases.nearly).args,
        Complete: fromCase(ProgressCases.complete).args,
        Percentage: fromCase(ProgressCases.percentage).args,
        "Hidden label": fromCase(ProgressCases.hidden).args,
        "Hidden value": fromCase(ProgressCases.valueHidden).args,
        "Hidden captions": fromCase(ProgressCases.reached).args,
        "Long label": fromCase(ProgressCases.long).args,
        "Unbroken label": fromCase(ProgressCases.unbroken).args,
        "Right to left": fromCase(ProgressCases.rightToLeft).args,
        "Changes with a press": fromCase(ProgressCases.press).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "number", if: example },
    max: { control: "number", if: example },
    valueText: { control: "text", if: example },
    labelHidden: { type: "boolean", control: "boolean", if: example },
    valueHidden: { type: "boolean", control: "boolean", if: example },
    step: { control: "number", if: example },
    narrow: { control: "boolean", if: example },
    rightToLeft: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Progress: StoryObj = {};
