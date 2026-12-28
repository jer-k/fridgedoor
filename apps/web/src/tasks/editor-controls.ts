import { Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { HiddenText } from "#components/ui/hidden-text";
import { Text } from "#components/ui/text";
import { Member } from "@fridgedoor/domain/members";
import { AllowanceReviewRequired, Conflict, NotFound } from "@fridgedoor/domain/shared";
import { InvalidTaskRequest, UnknownTaskMember } from "@fridgedoor/domain/tasks";
import { Effect, Schema, Stream } from "effect";

export const partsOfDay = [
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
] as const;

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

export function memberOptions(members: ReadonlyArray<typeof Member.Type>, disabled: boolean) {
  return members.map(({ id, name, colour }) => ({ value: id, label: name, dot: colour, disabled }));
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
  const element = h.div.key("notice").onMount(RevealNotice({ message }));

  const children = [
    Alert(h, { tone: "danger", live: true, message: message ?? undefined }),
    Text(h, { element: h.p.attr("role", "status"), children: [busy ? "Saving…" : ""] }),
  ];

  return message === null && !busy
    ? HiddenText(h, { element, children })
    : element.children(children);
}
