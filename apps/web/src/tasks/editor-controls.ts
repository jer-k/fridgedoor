import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AlertDialog } from "effect/ui/kit";
import { Member } from "@fridgedoor/domain/members";
import { AllowanceReviewRequired, Conflict, NotFound } from "@fridgedoor/domain/shared";
import { InvalidTaskRequest, UnknownTaskMember } from "@fridgedoor/domain/tasks";
import { Schema } from "effect";

export const partsOfDay = [
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
] as const;

export function toggleChoice<A>(values: ReadonlyArray<A>, value: A) {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];
}

export const EditorItemStatus = Schema.Literals(["deleted", "unavailable"]);

export const EditorWriteError = UiSchema.TaggedEnum({
  Conflict: {},
  Deleted: {},
  Rejected: { reason: Schema.String, allowanceMemberId: Schema.optionalKey(Member.fields.id) },
});

export function editorError(error: { readonly _tag: string }) {
  if (Schema.is(Conflict)(error)) return EditorWriteError.Conflict();

  if (Schema.is(NotFound)(error)) return EditorWriteError.Deleted();

  if (Schema.is(AllowanceReviewRequired)(error)) {
    return EditorWriteError.Rejected({
      reason: "Approve or decline pending bonuses before deleting this task.",
      allowanceMemberId: error.memberId,
    });
  }

  if (Schema.is(InvalidTaskRequest)(error)) {
    return EditorWriteError.Rejected({ reason: error.message });
  }

  if (Schema.is(UnknownTaskMember)(error)) {
    return EditorWriteError.Rejected({ reason: "An assignee is no longer in the household." });
  }

  return EditorWriteError.Rejected({ reason: "Couldn’t save this change. Try again." });
}

export function EditorSelect<Msg, Value extends string>(
  h: Html.H<Msg>,
  label: string,
  selected: Value,
  choices: ReadonlyArray<readonly [Value, string]>,
  changed: (value: Value) => Msg,
) {
  return h.label.class("editor-field").children(
    label,
    h.select
      .value(selected)
      .on("change", ({ value }) => {
        const choice = choices.find(([key]) => key === value);

        return choice === undefined ? undefined : changed(choice[0]);
      })
      .children(choices.map(([key, text]) => h.option.key(key).attr("value", key).children(text))),
  );
}

export function EditorChip<Msg>(
  h: Html.H<Msg>,
  key: string,
  label: string,
  pressed: boolean,
  message: Msg,
  colour?: string,
) {
  return h.button
    .key(key)
    .class("editor-chip")
    .attrs({
      type: "button",
      "aria-pressed": pressed ? "true" : "false",
    })
    .on("click", message)
    .children(
      colour === undefined
        ? null
        : h.span
            .attrs({ "aria-hidden": "true", "data-part": "task-member-dot" })
            .style({ color: colour }),
      label,
    );
}

export function MemberChoices<Msg>(
  h: Html.H<Msg>,
  members: ReadonlyArray<typeof Member.Type>,
  picked: ReadonlyArray<string>,
  toggled: (id: string) => Msg,
) {
  return h.div
    .class("editor-choices")
    .children(
      members.map(({ id, name, colour }) =>
        EditorChip(h, id, name, picked.includes(id), toggled(id), colour),
      ),
    );
}

export function ConfirmDelete<Msg>(
  h: Html.H<Msg>,
  {
    kind,
    name,
    open,
    busy,
    requested,
    dismissed,
    confirmed,
  }: {
    readonly kind: "task" | "view";
    readonly name: string;
    readonly open: boolean;
    readonly busy: boolean;
    readonly requested: Msg;
    readonly dismissed: Msg;
    readonly confirmed: Msg;
  },
) {
  return AlertDialog(h, {
    key: "delete",
    props: { open, forceRenderBackdrop: true },
    onEmit: {
      RequestedOpen: () => requested,
      RequestedClose: () => dismissed,
      Settled: () => undefined,
    },
    view: (alertDialog) =>
      h.div(
        alertDialog
          .trigger(h.button.class("editor-button editor-danger"))
          .disabled(busy)
          .children(`Delete ${kind}`),
        alertDialog
          .portal(h.div)
          ?.children(
            alertDialog.backdrop(h.div.class("editor-backdrop")),
            alertDialog
              .viewport(h.div.class("editor-viewport"))
              .children(
                alertDialog
                  .popup(h.div.class("editor-panel task-delete-confirmation"))
                  .children(
                    alertDialog.title(h.h2).children(`Delete ${kind}?`),
                    alertDialog
                      .description(h.p)
                      .children(`“${name}” will be removed from the household board.`),
                    h.div
                      .class("editor-actions editor-confirm-actions")
                      .children(
                        alertDialog
                          .initialFocus(alertDialog.close(h.button.class("editor-button")))
                          .children("Cancel"),
                        h.button
                          .class("editor-button editor-danger")
                          .attr("type", "button")
                          .on("click", confirmed)
                          .children("Confirm delete"),
                      ),
                  ),
              ),
          ),
      ),
  });
}
