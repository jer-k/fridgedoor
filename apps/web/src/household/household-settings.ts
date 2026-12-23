import { SetupProgress } from "./setup-progress.ts";
import { ListMembers } from "#queries/list-members";
import { ListTaskOccurrences, ListTasks } from "#queries/task-board";
import { Member, MemberDetails } from "@fridgedoor/domain/members";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AlertDialog } from "effect/ui/kit";
import { MembersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { adminWriteError } from "./admin-error.ts";

const colours = [
  ["Forest", "#27634c"],
  ["Ocean", "#3979a8"],
  ["Plum", "#76508e"],
  ["Clay", "#ba5c46"],
  ["Goldenrod", "#d7a235"],
  ["Mint", "#8acfb2"],
] as const;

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
 */
export const HouseholdSettingsNoDeps = Html.component({
  name: "HouseholdSettings",
  props: Schema.Struct({
    live: Schema.Boolean,
    members: Schema.optionalKey(Schema.Array(Member)),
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
      $.evolve({ draft: { id, original: null, name: "", colour: colours[0][1] }, error: null }),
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
      const details = { name: draft.name.trim(), colour: draft.colour.trim() };

      if (details.name === "") return $.evolve({ error: "Enter a name." });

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

    const members =
      AsyncResult.isInitial(h.queries.members) && h.props.members !== undefined
        ? AsyncResult.success(h.props.members)
        : h.queries.members;

    return h.section.class("settings-panel").children(
      h.h2("Household"),
      AsyncResult.match(members, {
        onInitial: () => h.p.attr("role", "status").children("Loading members…"),
        onFailure: () => h.p.attr("role", "alert").children("Couldn’t load household members."),
        onSuccess: ({ value }) =>
          value.length === 0
            ? h.p("Your household has no members yet.")
            : h.ul.class("member-list").children(
                value.map((member) =>
                  h.li.key(member.id).children(
                    h.span
                      .class("member-colour")
                      .attr("aria-hidden", "true")
                      .style({ backgroundColor: member.colour }),
                    h.span.class("member-name").children(member.name),
                    h.button
                      .class("editor-button")
                      .attrs({ type: "button", "aria-label": `Edit ${member.name}` })
                      .disabled(draft !== null)
                      .on("click", Message.ClickedEditMember({ member }))
                      .children("Edit"),
                  ),
                ),
              ),
      }),
      error === null ? null : h.p.attr("role", "alert").class("editor-error").children(error),
      draft === null
        ? h.button
            .class("editor-button editor-primary")
            .attr("type", "button")
            .on("click", () => Message.ClickedAddMember({ id: SecureRandom.uuidV4Unsafe() }))
            .children("Add member")
        : h.form
            .class("member-form")
            .on("submit", Message.SubmittedMember())
            .children(
              h.h3(original ? `Edit ${original.name}` : "Add member"),
              h.fieldset.disabled(busy).children(
                h.label.class("editor-field").children(
                  "Name",
                  h.input
                    .value(draft.name)
                    .on("input", ({ value }) => Message.UpdatedName({ value })),
                ),
                h.label.class("editor-field").children(
                  "Colour",
                  h.input
                    .value(draft.colour)
                    .on("input", ({ value }) => Message.UpdatedColour({ value })),
                ),
                h.div
                  .class("editor-choices")
                  .attrs({ role: "group", "aria-label": "Preset colours" })
                  .children(
                    colours.map(([name, colour]) =>
                      h.button
                        .key(colour)
                        .class("editor-button member-swatch")
                        .attrs({
                          type: "button",
                          "aria-label": name,
                          "aria-pressed": draft.colour === colour ? "true" : "false",
                        })
                        .on("click", Message.UpdatedColour({ value: colour }))
                        .children(h.span.class("member-colour").style({ backgroundColor: colour })),
                    ),
                  ),
              ),
              h.div.class("editor-actions").children(
                original == null
                  ? null
                  : AlertDialog(h, {
                      props: { open: confirming },
                      onEmit: {
                        RequestedOpen: () => Message.RequestedOpenRemoveDialog(),
                        RequestedClose: () => Message.RequestedCloseRemoveDialog(),
                        Settled: () => undefined,
                      },
                      view: (dialog) =>
                        h.div(
                          dialog
                            .trigger(h.button.class("editor-button editor-danger"))
                            .attr("type", "button")
                            .disabled(busy)
                            .children("Remove member"),
                          dialog.portal(h.div)?.children(
                            dialog.backdrop(h.div.class("editor-backdrop")),
                            dialog.viewport(h.div.class("editor-viewport")).children(
                              dialog.popup(h.div.class("editor-panel")).children(
                                dialog.title(h.h2).children(`Remove ${original.name}?`),
                                dialog
                                  .description(h.p)
                                  .children(
                                    "Their tasks stay on the board. Tasks with no remaining assignees move to Up for Grabs. Recorded completions stay in the task history. Move any calendars they own before removing them.",
                                  ),
                                h.div.class("editor-actions").children(
                                  dialog
                                    .initialFocus(dialog.close(h.button.class("editor-button")))
                                    .attr("type", "button")
                                    .disabled(busy)
                                    .children("Cancel"),
                                  h.button
                                    .class("editor-button editor-danger")
                                    .attr("type", "button")
                                    .disabled(busy)
                                    .on("click", Message.ConfirmedRemoveMember())
                                    .children("Confirm removal"),
                                ),
                              ),
                            ),
                          ),
                        ),
                    }),
                h.button
                  .class("editor-button")
                  .attr("type", "button")
                  .disabled(busy)
                  .on("click", Message.ClickedCancel())
                  .children("Cancel"),
                h.button
                  .class("editor-button editor-primary")
                  .attr("type", "submit")
                  .disabled(busy)
                  .children("Save member"),
              ),
            ),
    );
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
