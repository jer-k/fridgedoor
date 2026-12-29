import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SegmentedControlCases } from "./segmented-control.cases.ts";

const three = fromCase(SegmentedControlCases.three);

const meta: Meta = {
  title: "Library/Actions/Segmented control",
  component: componentStory(three.component),
  args: three.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        "Three options": three.args,
        "Five options": fromCase(SegmentedControlCases.five).args,
        Narrow: fromCase(SegmentedControlCases.fiveNarrow).args,
        Disabled: fromCase(SegmentedControlCases.disabled).args,
        "Long labels": fromCase(SegmentedControlCases.long).args,
        "Unbroken word": fromCase(SegmentedControlCases.unbroken).args,
        Refused: fromCase(SegmentedControlCases.refused).args,
        "Right to left": fromCase(SegmentedControlCases.rtl).args,
      },
    },
  },
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    options: { control: "object" },
    refuses: { control: "text" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

export const SegmentedControl: StoryObj = {};
