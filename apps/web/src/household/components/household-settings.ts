import { Heading } from "#components/ui/heading";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { ColorPicker } from "#components/ui/color-picker";
import { pencil } from "#components/ui/icons/pencil";
import { plus } from "#components/ui/icons/plus";
import { SetupProgress } from "./setup-progress.ts";
import { ListMembers } from "#members/queries/list-members";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ListTasks } from "#tasks/queries/list-tasks";
import { Member, MemberDetails } from "@fridgedoor/domain/members";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button, pressWithId } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Text } from "#components/ui/text";
import { List, ListRow } from "#components/ui/list-row";
import { MembersApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { adminWriteError } from "#domain/admin/admin-error";

export const HouseholdSettingsMessage = UiSchema.TaggedEnum({
  ClickedAddMember: { id: Member.fields.id },
  ClickedEditMember: { member: Member },
  UpdatedName: { value: Schema.String },
  UpdatedColour: { value: Schema.String },
  SubmittedMember: {},
  ClickedCancel: {},
  RequestedOpenRemoveDialog: {},
  RequestedCloseRemoveDialog: {},
  ConfirmedRemoveMember: {},
  ReceivedChange: {},
  FoundChangedMember: {},
  FoundCreatedMember: { member: Member },
  SucceededSaveMember: {},
  FailedSaveMember: { reason: Schema.String },
  SucceededRemoveMember: {},
  FailedRemoveMember: { reason: Schema.String },
});

const Message = HouseholdSettingsMessage;

const changedMember = "This member changed on another device. Reopen their details to try again.";

const missingName = "Enter a name.";

const saveError = "Couldn’t save this member. Try again.";

const removeError = "Couldn’t remove this member. Check the member list and try again.";

export class RefreshMembers extends Command.Service<RefreshMembers>()("household/RefreshMembers", {
  args: {},
  invalidates: () => [ListMembers],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class SaveMember extends Command.Service<SaveMember>()("household/SaveMember", {
  args: { id: Member.fields.id, original: Schema.NullOr(Member), details: MemberDetails },
  success: Message,
  invalidates: () => [ListMembers],
}) {
  static readonly layer = this.toLayer(
    Effect.map(MembersApi, ({ members }) => ({ id, original, details }) => {
      const params = { memberId: id };

      const save =
        original === null
          ? members.create({ payload: { id, ...details } })
          : members.update({ params, payload: { ...details, version: original.version } });

      return save.pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.succeed(Message.SucceededSaveMember()),
          onFailure: (error) => {
            if (Predicate.isTagged("Conflict")(error)) {
              return members.get({ params }).pipe(
                Effect.match({
                  onSuccess: (member) => {
                    if (member.name === details.name && member.colour === details.colour) {
                      return Message.SucceededSaveMember();
                    }

                    return original === null
                      ? Message.FoundCreatedMember({ member })
                      : Message.FoundChangedMember();
                  },
                  onFailure: () =>
                    original === null
                      ? Message.FailedSaveMember({ reason: saveError })
                      : Message.FoundChangedMember(),
                }),
              );
            }

            if (original !== null && Predicate.isTagged("NotFound")(error)) {
              return Effect.succeed(Message.FoundChangedMember());
            }

            return Effect.succeed(
              Message.FailedSaveMember({ reason: adminWriteError(error) ?? saveError }),
            );
          },
        }),
        Effect.timeoutOrElse({
          duration: "5 seconds",
          orElse: () => Effect.succeed(Message.FailedSaveMember({ reason: saveError })),
        }),
      );
    }),
  );
}

export class RemoveMember extends Command.Service<RemoveMember>()("household/RemoveMember", {
  args: { member: Member },
  success: Message,
  invalidates: () => [ListMembers, ListTasks, ListTaskOccurrences],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MembersApi,
      (api) =>
        ({ member }) =>
          api.members
            .remove({
              params: { memberId: member.id },
              query: { version: member.version },
            })
            .pipe(
              Effect.matchEffect({
                onSuccess: () => Effect.succeed(Message.SucceededRemoveMember()),
                onFailure: (error) => {
                  if (Predicate.isTagged("NotFound")(error)) {
                    return Effect.succeed(Message.SucceededRemoveMember());
                  }

                  if (Predicate.isTagged("AllowanceReviewRequired")(error)) {
                    return Effect.succeed(
                      Message.FailedRemoveMember({
                        reason: `Review ${member.name} in Settings → Allowances. Approve or decline pending earnings and settle any balance or credit before removing this member.`,
                      }),
                    );
                  }

                  if (Predicate.isTagged("Conflict")(error)) {
                    return api.members.get({ params: { memberId: member.id } }).pipe(
                      Effect.match({
                        onSuccess: (current) =>
                          current.version !== member.version
                            ? Message.FoundChangedMember()
                            : Message.FailedRemoveMember({
                                reason:
                                  "This member still owns a calendar. Remove or reassign it first.",
                              }),
                        onFailure: (error) =>
                          Predicate.isTagged("NotFound")(error)
                            ? Message.SucceededRemoveMember()
                            : Message.FailedRemoveMember({
                                reason: "Couldn’t verify this member’s details. Try again.",
                              }),
                      }),
                    );
                  }

                  return Effect.succeed(
                    Message.FailedRemoveMember({
                      reason: adminWriteError(error) ?? removeError,
                    }),
                  );
                },
              }),
              Effect.timeoutOrElse({
                duration: "5 seconds",
                orElse: () => Effect.succeed(Message.FailedRemoveMember({ reason: removeError })),
              }),
            ),
    ),
  );
}

const Draft = Schema.Struct({
  id: Member.fields.id,
  original: Schema.NullOr(Member),
  name: Schema.String,
  colour: Schema.String,
});

/**
 * `members` is the list a page already holds. The card shows it until its own
 * read answers, so it is drawn at its full height from the first frame.
 * Administration instead reserves three rows while the list loads.
 */
export const HouseholdSettingsNoDeps = Html.component({
  name: "HouseholdSettings",
  props: Schema.Struct({
    live: Schema.Boolean,
    members: Schema.optionalKey(Schema.Array(Member)),
    reserveRoster: Schema.optionalKey(Schema.Boolean),
    headingLevel: Schema.optionalKey(Schema.Literal(3)),
  }),
  model: Schema.Struct({
    live: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    confirming: Schema.Boolean,
    busy: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  restore: false,
  reads: {
    setup: {
      owner: SetupProgress,
      optional: true,
      report: ({ draft }) => (draft === null ? null : "members"),
    },
  },
  message: Message,
  queries: { members: { query: ListMembers, args: () => ({}) } },
}).make({
  init: ({ props }) => ({
    live: props.live,
    draft: null,
    confirming: false,
    busy: false,
    error: null,
  }),
  subscriptions: ({ model }) => [
    model.live &&
      Subscription.make(
        "changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
      ),
  ],
  update: {
    ReceivedChange: ($) => $.run(RefreshMembers.make({})),
    FoundChangedMember: ($) =>
      $.evolve({ draft: null, confirming: false, busy: false, error: changedMember }),
    FoundCreatedMember: ($, { member }) => {
      const { draft } = $.model;

      if (draft === null) return $.model;

      return $.evolve({
        draft: { ...draft, original: member },
        busy: false,
        error: "This member was already added, and saving again will update their details.",
      });
    },
    ClickedAddMember: ($, { id }) =>
      $.evolve({ draft: { id, original: null, name: "", colour: "#27634c" }, error: null }),
    ClickedEditMember: ($, { member }) =>
      $.evolve({
        draft: { id: member.id, original: member, name: member.name, colour: member.colour },
        error: null,
      }),
    UpdatedName: ($, { value }) =>
      $.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, name: value } }),
    UpdatedColour: ($, { value }) =>
      $.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, colour: value } }),
    SubmittedMember: ($) => {
      const { busy, draft } = $.model;

      if (busy || draft === null) return $.model;
      const details = { name: draft.name.trim(), colour: draft.colour };

      if (details.name === "") return $.evolve({ error: missingName });

      return $.evolve({ busy: true, error: null }).run(
        SaveMember.make({ id: draft.id, original: draft.original, details }).pipe(
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    ClickedCancel: ($) => $.evolve({ draft: null, error: null }),
    RequestedOpenRemoveDialog: ($) => $.evolve({ confirming: true }),
    RequestedCloseRemoveDialog: ($) => ($.model.busy ? $.model : $.evolve({ confirming: false })),
    ConfirmedRemoveMember: ($) => {
      const { busy, draft } = $.model;

      if (busy || !draft?.original) return $.model;

      return $.evolve({ busy: true, error: null }).run(
        RemoveMember.make({ member: draft.original }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    SucceededSaveMember: ($) => $.evolve({ draft: null, busy: false }),
    FailedSaveMember: ($, { reason }) => $.evolve({ error: reason, busy: false }),
    SucceededRemoveMember: ($) => $.evolve({ draft: null, confirming: false, busy: false }),
    FailedRemoveMember: ($, { reason }) =>
      $.evolve({ error: reason, confirming: false, busy: false }),
  },
  view: (h, { draft, confirming, busy, error }) => {
    const original = draft?.original;
    const saving = busy && !confirming;

    const members =
      AsyncResult.isInitial(h.queries.members) && h.props.members !== undefined
        ? AsyncResult.success(h.props.members)
        : h.queries.members;

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: AsyncResult.isFailure(members) ? "Couldn’t load household members." : undefined,
    });

    const list = AsyncResult.match(members, {
      onInitial: () =>
        Text(h, {
          element: h.p.attr("role", "status"),
          tone: "muted",
          children: ["Loading members…"],
        }),
      onFailure: () => false as const,
      onSuccess: ({ value }) =>
        value.length === 0
          ? Text(h, { tone: "muted", children: ["Your household has no members yet."] })
          : List(h, {
              children: value.map((member) =>
                ListRow(h, {
                  key: member.id,
                  title: member.name,
                  leading: h.span
                    .class("member-colour")
                    .attr("aria-hidden", "true")
                    .style({ backgroundColor: member.colour }),
                  trailing: Button(h, {
                    iconOnly: true,
                    label: `Edit ${member.name}`,
                    icon: pencil,
                    disabled: draft !== null,
                    keepFocusWhenDisabled: true,
                    onPress: Message.ClickedEditMember({ member }),
                  }),
                }),
              ),
            }),
    });

    const more =
      h.props.reserveRoster &&
      AsyncResult.isSuccess(members) &&
      members.value.length > 3 &&
      Text(h, {
        size: "caption",
        tone: "muted",
        children: [`Scroll for all ${members.value.length} members`],
      });

    const errorAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: error === null || error === missingName ? undefined : error,
    });

    const addButton = Button(h, {
      iconOnly: true,
      label: "Add member",
      icon: plus,
      part: pressWithId((id) => Message.ClickedAddMember({ id })),
    });

    const nameField =
      draft !== null &&
      Field(h, {
        key: "name",
        label: "Name",
        disabled: busy,
        error: error === missingName ? error : undefined,
        control: (field) =>
          Input(h, {
            field,
            value: draft.name,
            onInput: (value) => Message.UpdatedName({ value }),
          }),
      });

    const colourField =
      draft !== null &&
      ColorPicker(h, {
        key: "colour",
        value: draft.colour,
        disabled: busy,
        onSelect: (value) => Message.UpdatedColour({ value }),
      });

    const removeDialog =
      original != null &&
      ConfirmDialog(h, {
        open: confirming,
        title: `Remove ${original.name}?`,
        message:
          "Their tasks stay on the board. Tasks with no remaining assignees move to Up for Grabs. Recorded completions stay in the task history. Move any calendars they own before removing them.",
        confirm: { label: "Confirm removal", onPress: Message.ConfirmedRemoveMember() },
        onCancel: Message.RequestedCloseRemoveDialog(),
        onOpen: Message.RequestedOpenRemoveDialog(),
        pending: busy,
        trigger: (part) =>
          Button(h, {
            label: "Remove",
            accessibleLabel: "Remove member",
            variant: "danger",
            disabled: busy,
            part,
          }),
      });

    const cancelButton = Button(h, {
      label: "Cancel",
      disabled: busy,
      onPress: Message.ClickedCancel(),
    });

    const saveButton = Button(h, {
      label: "Save",
      accessibleLabel: "Save member",
      variant: "primary",
      type: "submit",
      pending: saving,
      disabled: busy && confirming,
    });

    const form =
      draft !== null &&
      Stack(h, {
        element: h.form.key("member-editor").on("submit", Message.SubmittedMember()),
        children: [
          Heading(h, {
            level: h.props.headingLevel === 3 ? 4 : 3,
            size: "subtitle",
            children: [original ? `Edit ${original.name}` : "Add member"],
          }),
          nameField,
          colourField,
          Row(h, {
            justify: "end",
            children: [
              removeDialog,
              Row(h, { justify: "end", gap: "small", children: [cancelButton, saveButton] }),
            ],
          }),
        ],
      });

    return Card(h, {
      title: "Members",
      headingLevel: h.props.headingLevel,
      action: form ? undefined : addButton,
      children: [
        h.props.reserveRoster
          ? h.div.class("member-roster").children(more, list, loadAlert)
          : Stack(h, { children: [list, loadAlert] }),
        errorAlert,
        form,
      ],
    });
  },
});

export const HouseholdSettings = HouseholdSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListMembers.layer,
      SaveMember.layer,
      RemoveMember.layer,
      RefreshMembers.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(MembersApi.layer)),
  ),
);
