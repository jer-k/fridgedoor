import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { MemberPicker as Picker } from "../../src/components/member-picker.ts";
import { Heading } from "#components/ui/heading";
import {
  MemberPickerCases,
  MemberPickerExample,
  memberPickerExampleProps,
} from "./member-picker.cases.ts";

const examples = {
  Everyone: fromCase(MemberPickerCases.everyone).args,
  "Selected member": fromCase(MemberPickerCases.selected).args,
  "Missing selection": fromCase(MemberPickerCases.removed).args,
  "Right to left": fromCase(MemberPickerCases.rtl).args,
  "Empty household": fromCase(MemberPickerCases.empty).args,
  "Wall density": fromCase(MemberPickerCases.wall).args,
  "Narrow long names": fromCase(MemberPickerCases["long-names"]).args,
};

const MemberPickerStory = Html.component({
  name: "MemberPickerStory",
  props: Schema.Struct({
    ...memberPickerExampleProps.fields,
    members: Schema.optionalKey(memberPickerExampleProps.fields.members),
    initialValue: Schema.optionalKey(memberPickerExampleProps.fields.initialValue),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, members, initialValue, ...props } = h.props;

    if (gallery === true)
      return h.div
        .class(
          "mx-auto grid min-w-0 max-w-[76rem] grid-cols-[repeat(auto-fit,minmax(min(100%,23rem),1fr))] items-start gap-6",
        )
        .children(
          Object.entries(examples).map(([title, props]) =>
            h.section
              .key(title)
              .class(`grid min-w-0 grid-cols-1 gap-1 ${props.narrow ? "col-span-full" : ""}`)
              .children(
                h.div
                  .class("px-1.5")
                  .children(Heading(h, { level: 2, size: "subtitle", children: [title] })),
                MemberPickerExample(h, {
                  key: title,
                  props: { ...props, label: `${title} filter` },
                }),
              ),
          ),
        );

    return MemberPickerExample(h, {
      props: { ...props, members: members ?? [], initialValue: initialValue ?? null },
    });
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Member Picker",
  component: componentStory(MemberPickerStory, { target: Picker }),
  args: gallery,
  parameters: {
    controls: {
      include: ["preset", "members", "initialValue", "label", "direction"],
    },
    effect: {
      key: (args) => JSON.stringify([args["preset"], args["members"], args["initialValue"]]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    members: { control: "object", if: individual },
    initialValue: {
      name: "Starting member ID",
      control: "text",
      description: "Null selects Everyone.",
      if: individual,
    },
    label: { name: "Accessible label", control: "text", if: individual },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: individual },
    density: { table: { disable: true } },
    narrow: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const MemberPicker: StoryObj = {};
