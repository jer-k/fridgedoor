import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SheetCases, sheetKinds } from "./sheet.cases.ts";

const details = fromCase(SheetCases.details);

const gallery = {};

const meta: Meta = {
  title: "App/Components/UI/Sheet",
  component: componentStory(details.component),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        "Event details": details.args,
        "Content only": fromCase(SheetCases.content).args,
        "Long content": fromCase(SheetCases.long).args,
        "Filter form": fromCase(SheetCases.form).args,
        Editor: fromCase(SheetCases.editor).args,
        "Rename form": fromCase(SheetCases.rename).args,
        "Long text": fromCase(SheetCases.longTitle).args,
        Saving: fromCase(SheetCases.saving).args,
        "Refused close": fromCase(SheetCases.refuses).args,
        "Nested dialog": fromCase(SheetCases.nested).args,
        "Right to left": fromCase(SheetCases.rtl).args,
        "External trigger": fromCase(SheetCases.elsewhere).args,
        "Discard question": fromCase(SheetCases.asking).args,
      },
    },
  },
  argTypes: { kind: { control: "select", options: sheetKinds } },
};

export default meta;

export const Sheet: StoryObj = {};
