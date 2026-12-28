import { Id } from "@fridgedoor/domain/shared";
import { MemberDetails } from "@fridgedoor/domain/members";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Chips } from "./ui/chips.ts";

/** The household roster in display order and the caller's current filter. */
export const MemberPickerProps = Schema.Struct({
  /** Member IDs are unique. Only the ID, name and colour are needed. */
  members: Schema.Array(Schema.Struct({ id: Id, ...MemberDetails.fields })),
  /** Use null for Everyone. Reset to null after the roster loads if the selected ID has disappeared. */
  value: Schema.NullOr(Id),
  /** Accessible name of the group. Defaults to "Filter by person". */
  label: Schema.optional(Schema.String),
});

/** `PickedMember` carries the chosen ID or null for Everyone. Pass it back as `value` to apply it. */
export const MemberPickerEvents = UiSchema.TaggedEnum({
  PickedMember: { memberId: Schema.NullOr(Id) },
});

/** The empty string is reserved for Everyone because household IDs are nonempty. */
const everyone = "";

/** The person filter with a caller-owned single selection. */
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
          avatar: { name: member.name, color: member.colour },
        })),
      ],
      onSelect: (picked) =>
        MemberPickerEvents.PickedMember({ memberId: picked === everyone ? null : picked }),
    });
  },
});

/** Render a named group of Everyone and member chips, one of them picked. */
export const MemberPicker = MemberPickerNoDeps;
