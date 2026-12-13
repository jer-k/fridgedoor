import { Id } from "@fridgedoor/domain/shared";
import { MemberDetails } from "@fridgedoor/domain/members";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { RadioGroup } from "effect/ui/kit";
import { MemberAvatar } from "./member-avatar.ts";
import "./member-picker.css";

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

/** The Orchard person filter with a caller-owned single selection. */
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

    return RadioGroup(h, {
      props: {
        value: value ?? everyone,
        items: [{ value: everyone }, ...members.map(({ id }) => ({ value: id }))],
      },
      onEmit: {
        Picked: ({ value }) =>
          MemberPickerEvents.PickedMember({ memberId: value === everyone ? null : value }),
      },
      view: (group) =>
        group
          .root(h.div.class("fd-member-picker").attr("aria-label", label ?? "Filter by person"))
          .children(
            group
              .radio({ element: h.button.class("fd-member-picker-option"), value: everyone })
              .children("Everyone"),
            members.map((member) =>
              group
                .radio({ element: h.button.class("fd-member-picker-option"), value: member.id })
                .children(
                  MemberAvatar(h, { member, size: "compact", decorative: true }),
                  h.span.attr("dir", "auto").children(member.name.trim() || "Household member"),
                ),
            ),
          ),
    });
  },
});

/** Render a named group of Everyone and member pills using the inherited Orchard theme and density. */
export const MemberPicker = MemberPickerNoDeps;
