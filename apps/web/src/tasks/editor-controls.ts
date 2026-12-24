import { Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Member } from "@fridgedoor/domain/members";
import { AllowanceReviewRequired, Conflict, NotFound } from "@fridgedoor/domain/shared";
import { InvalidTaskRequest, UnknownTaskMember } from "@fridgedoor/domain/tasks";
import { Effect, Schema, Stream } from "effect";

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

/** Brings a new message into view, since the editor's buttons stay put while its content scrolls. */
const RevealNotice = Mount.make(
  "RevealEditorNotice",
  { args: { message: Schema.NullOr(Schema.String) } },
  (notice: HTMLElement, _, changes) =>
    Stream.runForEach(changes, ({ message }) =>
      Effect.sync(() => {
        if (message !== null) notice.scrollIntoView({ block: "nearest" });
      }),
    ).pipe(Effect.as(Component.noop)),
);

/** What an editor says about its last write: why it needs attention, and that it is saving. */
export function EditorNotice<Msg>(h: Html.H<Msg>, message: string | null, busy: boolean) {
  return h.div
    .key("notice")
    .class(message === null && !busy ? "task-editor-quiet" : "")
    .onMount(RevealNotice({ message }))
    .children(
      Alert(h, { tone: "danger", live: true, message: message ?? undefined }),
      h.p
        .class("task-editor-note")
        .attr("role", "status")
        .children(busy ? "Saving…" : ""),
    );
}
