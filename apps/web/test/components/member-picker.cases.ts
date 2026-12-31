import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  MemberPicker,
  MemberPickerEvents,
  MemberPickerProps,
} from "../../src/components/member-picker.ts";

export const sampleMembers = [
  { id: "ari", name: "Ari Soto", colour: "#b77d50" },
  { id: "sam", name: "Sam Okafor", colour: "#6f9272" },
  { id: "noa", name: "Noa Chen", colour: "#9082af" },
];

export const longName = "Alexandria Rose MontgomeryFitzgeraldWainwrightDeLaVega";

const extendedHousehold = [
  ...sampleMembers,
  { id: "alexandria", name: longName, colour: "#a66a78" },
  { id: "eden", name: "Eden Shah", colour: "#977645" },
  { id: "ani", name: "Ani Reyes", colour: "#608c8b" },
  { id: "milo", name: "Milo Laurent", colour: "#546a92" },
  { id: "inez", name: "Inés Rubio", colour: "#8b8361" },
  { id: "jo", name: "Jo Mendez", colour: "#a06f8e" },
  { id: "dara", name: "Dara Kim", colour: "#7d9471" },
];

export const memberPickerExampleProps = Schema.Struct({
  members: MemberPickerProps.fields.members,
  initialValue: MemberPickerProps.fields.value,
  label: Schema.optional(Schema.String),
  direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
  density: Schema.optional(Schema.Literal("wall")),
  narrow: Schema.optional(Schema.Boolean),
});

export type MemberPickerExampleProps = typeof memberPickerExampleProps.Type;

export const MemberPickerExample = Html.component({
  name: "MemberPickerExample",
  props: memberPickerExampleProps,
  model: MemberPickerProps.fields.value,
  message: MemberPickerEvents,
}).make({
  init: ({ props }) => props.initialValue,
  update: (_, { memberId }) => memberId,
  view: (h, value) =>
    h.div
      .class(
        `box-border min-w-0 px-1.5 pt-1.5 ${h.props.narrow === true ? "w-full max-w-80 pb-12" : "pb-1.5"}`,
      )
      .attrs({ dir: h.props.direction, "data-density": h.props.density })
      .children(
        MemberPicker(h, {
          props: { members: h.props.members, value, label: h.props.label },
          onEmit: { PickedMember: ({ memberId }) => MemberPickerEvents.PickedMember({ memberId }) },
        }),
      ),
});

export const MemberPickerCases = Case.make(MemberPickerExample, {
  everyone: { props: { members: sampleMembers, initialValue: null } },
  selected: { props: { members: sampleMembers, initialValue: "sam" } },
  empty: { props: { members: [], initialValue: null } },
  removed: { props: { members: sampleMembers, initialValue: "removed-member" } },
  "long-names": {
    props: { members: extendedHousehold, initialValue: "alexandria", narrow: true },
  },
  wall: { props: { members: sampleMembers, initialValue: "ari", density: "wall" } },
  rtl: {
    props: {
      members: [
        { id: "lina", name: "لينا منصور", colour: "#b77d50" },
        { id: "zayn", name: "زين خليل", colour: "#6f9272" },
      ],
      initialValue: null,
      direction: "rtl",
    },
  },
});
