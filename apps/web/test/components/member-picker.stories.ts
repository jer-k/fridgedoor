import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { MemberPicker } from "../../src/components/member-picker.ts";
import { MemberPickerCases, type MemberPickerExampleProps } from "./member-picker.cases.ts";

const everyone = fromCase(MemberPickerCases.everyone);

const meta: Meta<MemberPickerExampleProps> = {
  title: "App/Member picker",
  component: componentStory(everyone.component, { target: MemberPicker }),
  args: everyone.args,
  parameters: {
    effect: {
      key: ({ preset, initialValue }) => JSON.stringify([preset, initialValue]),
      presets: {
        Everyone: everyone.args,
        "One member": fromCase(MemberPickerCases.selected).args,
        "Empty household": fromCase(MemberPickerCases.empty).args,
        "Removed member": fromCase(MemberPickerCases.removed).args,
        "Large household": fromCase(MemberPickerCases["long-names"]).args,
        "Right to left": fromCase(MemberPickerCases.rtl).args,
      },
    },
  },
  argTypes: {
    members: { control: "object" },
    initialValue: { control: "text", description: "Starting member ID. Null selects Everyone." },
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    density: { table: { disable: true } },
  },
};

export default meta;

/** Choose whose plans and chores to show on Today. */
export const PersonFilter: StoryObj<MemberPickerExampleProps> = {};
