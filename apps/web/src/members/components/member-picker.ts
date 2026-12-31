import { Id } from "@fridgedoor/domain/shared";
import { MemberDetails } from "@fridgedoor/domain/members";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Chips } from "#components/ui/chips";

export const MemberPickerProps = Schema.Struct({
  members: Schema.Array(Schema.Struct({ id: Id, ...MemberDetails.fields })),
  /** Use null for Everyone. An ID outside the roster leaves the group unselected until the caller changes it. */
  value: Schema.NullOr(Id),
  label: Schema.optional(Schema.String),
});

/** `PickedMember` carries the chosen ID or null for Everyone. Pass it back as `value` to apply it. */
export const MemberPickerEvents = UiSchema.TaggedEnum({
  PickedMember: { memberId: Schema.NullOr(Id) },
});

/** The empty string is reserved for Everyone because household IDs are nonempty. */
const everyone = "";

export const MemberPickerNoDeps = Html.component({
  name: "MemberPicker",
  props: MemberPickerProps,
  model: Schema.Null,
  message: MemberPickerEvents,
  events: MemberPickerEvents,
}).make({
  init: () => null,
  update: (state, event) => state.emit(event),
  view: (h) => {
    const { members, value, label } = h.props;

    return Chips(h, {
      key: "people",
      label: label ?? "Filter by person",
      value: value ?? everyone,
      options: [
        { value: everyone, label: "Everyone" },
        ...members.map((member) => ({
          value: member.id,
          label: member.name.trim() || "Household member",
          dot: member.colour,
        })),
      ],
      onSelect: (picked) =>
        MemberPickerEvents.PickedMember({ memberId: picked === everyone ? null : picked }),
    });
  },
});

export const MemberPicker = MemberPickerNoDeps;
