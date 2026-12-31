import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { alertTones } from "../../../src/components/ui/alert.ts";
import { AlertCases } from "./alert.cases.ts";

const gallery = fromCase(AlertCases.gallery);

const playground = fromCase(AlertCases.action);

const meta: Meta = {
  title: "App/Components/UI/Alert",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: playground.args,
        "Message only": fromCase(AlertCases.info).args,
        "Title and message": fromCase(AlertCases.success).args,
        "With action": fromCase(AlertCases.action).args,
        "Long wrapping content": fromCase(AlertCases.long).args,
        "Live message": fromCase(AlertCases.appears).args,
      },
    },
  },
  argTypes: {
    tone: { control: "radio", options: alertTones, if: { arg: "preset", neq: "Gallery" } },
    title: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    message: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    action: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    live: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    afterPress: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    narrow: { control: "boolean", if: { arg: "preset", neq: "Gallery" } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Alert: StoryObj = {};
