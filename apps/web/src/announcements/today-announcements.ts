import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#queries/retry-failed-read";
import { ListAnnouncements } from "#queries/announcements";
import {
  Announcement,
  AnnouncementEdit,
  AnnouncementId,
  AnnouncementPin,
  AnnouncementText,
} from "@fridgedoor/domain/announcements";
import { Effect, Layer, Match, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { DialogInteraction, DialogTrigger, type ButtonElement } from "effect/ui/kit";
import { Alert } from "#components/ui/alert";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { DiscardQuestion } from "#components/discard-question";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { Heading } from "#components/ui/heading";
import { HiddenText } from "#components/ui/hidden-text";
import { IconButton } from "#components/ui/icon-button";
import { pencil } from "#components/ui/icons/pencil";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Textarea } from "#components/ui/textarea";
import { AnnouncementsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { KeepFocusThroughMove } from "#components/keep-focus-through-move";
import "./today-announcements.css";

const Panel = UiSchema.TaggedEnum({
  List: {},
  New: {},
  Edit: { note: Announcement },
  Remove: { note: Announcement },
});

const Write = UiSchema.TaggedEnum({
  Create: { id: Schema.NullOr(AnnouncementId), text: AnnouncementText },
  Edit: { id: AnnouncementId, ...AnnouncementEdit.fields },
  Pin: { id: AnnouncementId, ...AnnouncementPin.fields },
  Remove: { id: AnnouncementId, version: Announcement.fields.version },
});

const Issue = Schema.Literals(["invalid", "changed", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  OpenedDialog: { post: Schema.Boolean, method: DialogInteraction },
  RequestedClose: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
  ClickedList: {},
  ClickedPost: {},
  ClickedEdit: { note: Announcement },
  ClickedPin: { note: Announcement },
  ClickedRemove: { note: Announcement },
  ChangedText: { text: Schema.String },
  SubmittedAnnouncement: {},
  ClickedReview: { note: Schema.NullOr(Announcement), keepDraft: Schema.Boolean },
  ClickedRetry: {},
  ClickedRetryLoading: {},
  StoppedRetrying: {},
  RefreshedAnnouncements: {},
  ChangedConnectivity: { online: Schema.Boolean },
  ChangedVisibility: { visible: Schema.Boolean },
  SavedAnnouncement: { action: Schema.Literals(["Create", "Edit", "Pin", "Remove"]) },
  FailedAnnouncement: { write: Write, issue: Issue },
});

export { Message as TodayAnnouncementsMessage };

const DraftInput = Html.ref("AnnouncementDraft", "textarea");

const PanelContent = Html.ref("AnnouncementsPanel", "div");

const Feedback = Html.ref("AnnouncementFeedback", "div");

const CancelRemoval = Html.ref("CancelRemoval", "button");

const focusDraft = HtmlCommand.focus(DraftInput, () => Component.noop);

const focusPanel = HtmlCommand.focus(PanelContent, () => Component.noop);

const focusCancel = HtmlCommand.focus(CancelRemoval, () => Component.noop);

const focusFeedback = HtmlCommand.focus(Feedback, () => Component.noop);

class RefreshAnnouncements extends Command.Service<RefreshAnnouncements>()(
  "announcements/Refresh",
  { invalidates: () => [ListAnnouncements] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

type Attempt =
  | Exclude<typeof Write.Type, { readonly _tag: "Create" }>
  | (typeof Write.cases.Create.Type & { readonly id: string });

function sendWrite(api: AnnouncementsApi["Service"]["announcements"], write: Attempt) {
  return Match.value(write).pipe(
    Match.tagsExhaustive({
      Create: ({ id, text }) => api.create({ payload: { id, text } }).pipe(Effect.asVoid),
      Edit: ({ id, text, version }) =>
        api
          .update({ params: { announcementId: id }, payload: { text, version } })
          .pipe(Effect.asVoid),
      Pin: ({ id, pinned, version }) =>
        api
          .setPinned({ params: { announcementId: id }, payload: { pinned, version } })
          .pipe(Effect.asVoid),
      Remove: ({ id, version }) =>
        api.remove({ params: { announcementId: id }, query: { version } }),
    }),
  );
}

const isConflict = Predicate.isTagged("Conflict");

const isMissing = Predicate.isTagged("NotFound");

const validText = Schema.is(AnnouncementText);

class WriteAnnouncement extends Command.Service<WriteAnnouncement>()("announcements/Write", {
  args: { write: Write },
  success: Message,
  invalidates: () => [ListAnnouncements],
}) {
  static readonly layer = this.toLayer(
    Effect.map(AnnouncementsApi, ({ announcements }) => ({ write }) => {
      const attempt = Write.guards.Create(write)
        ? { ...write, id: write.id ?? SecureRandom.uuidV4Unsafe() }
        : write;

      return sendWrite(announcements, attempt).pipe(
        Effect.timeout("3 seconds"),
        Effect.match({
          onSuccess: () => Message.SavedAnnouncement({ action: attempt._tag }),
          onFailure: (error) =>
            Message.FailedAnnouncement({
              write: attempt,
              issue: isConflict(error) || isMissing(error) ? "changed" : "unconfirmed",
            }),
        }),
      );
    }),
  );
}

const save = (write: typeof Write.Type) =>
  WriteAnnouncement.make({ write }).pipe(Command.afterRefetch("1 second"));

const title = {
  List: "Announcements",
  New: "Post an announcement",
  Edit: "Edit announcement",
  Remove: "Remove announcement?",
};

const savedText = {
  Create: "Announcement posted.",
  Edit: "Announcement updated.",
  Pin: "Pin updated.",
  Remove: "Announcement removed.",
};

const currentList = (result: AsyncResult.AsyncResult<ReadonlyArray<Announcement>, unknown>) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

const selectedNote = (panel: typeof Panel.Type) => ("note" in panel ? panel.note : undefined);

function dirty(panel: typeof Panel.Type, text: string) {
  return (
    (Panel.guards.New(panel) && text !== "") ||
    (Panel.guards.Edit(panel) && text !== panel.note.text)
  );
}

/** The opening words of a note, which tell its buttons apart from the other rows'. */
function noteName(notes: ReadonlyArray<Announcement>, note: Announcement) {
  const snippet = ({ text }: Announcement) => {
    const line = Array.from(text.trim().replace(/\s+/gu, " "));

    return line.length > 40 ? `${line.slice(0, 40).join("").trimEnd()}…` : line.join("");
  };

  const name = snippet(note);
  const alike = notes.filter((other) => snippet(other) === name);

  return alike.length > 1 ? `“${name}” (${alike.indexOf(note) + 1})` : `“${name}”`;
}

/**
 * How the dialog is told Post was pressed. After a touch it keeps focus off
 * its first field, but Post opens straight into the draft, so a tap counts as
 * a mouse press.
 */
const draftOpenMethod = (method: DialogInteraction): DialogInteraction =>
  method === "touch" ? "mouse" : method;

export const TodayAnnouncementsNoDeps = Html.component({
  name: "TodayAnnouncements",
  props: Schema.Struct({
    hidden: Schema.optional(Schema.Boolean),
    dialogId: Schema.optional(Schema.String),
    fallbackFocusId: Schema.optional(Schema.String),
  }),
  restore: false,
  model: Schema.Struct({
    panel: Schema.NullOr(Panel),
    closing: Schema.NullOr(Panel),
    openedByPost: Schema.Boolean,
    openMethod: Schema.NullOr(DialogInteraction),
    pinning: Schema.NullOr(AnnouncementId),
    text: Schema.String,
    online: Schema.Boolean,
    visible: Schema.Boolean,
    saving: Schema.Boolean,
    retry: Schema.NullOr(Write),
    issue: Schema.NullOr(Issue),
    status: Schema.String,
    asking: Schema.Boolean,
  }),
  message: Message,
  queries: { notes: { query: ListAnnouncements, args: () => ({}) } },
}).make({
  init: () => ({
    panel: null,
    closing: null,
    openedByPost: true,
    openMethod: null,
    pinning: null,
    text: "",
    online: true,
    visible: false,
    saving: false,
    retry: null,
    issue: null,
    status: "",
    asking: false,
  }),
  update: {
    OpenedDialog: ($, { post, method }) =>
      $.evolve({
        panel: post ? Panel.New() : Panel.List(),
        openedByPost: post,
        openMethod: post ? draftOpenMethod(method) : method,
        text: "",
        issue: null,
        status: "",
        asking: false,
      }),
    RequestedClose: ($) => {
      const { panel, saving, retry, text } = $.model;

      if (panel === null || saving || retry !== null) return $.model;

      if (dirty(panel, text)) return $.evolve({ asking: true });

      return $.evolve({ panel: null, closing: panel, issue: null, status: "" });
    },
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    ClickedDiscard: ($) =>
      $.evolve({ panel: null, closing: $.model.panel, issue: null, status: "", asking: false }),
    ClickedList: ($) =>
      $.evolve({ panel: Panel.List(), text: "", issue: null, status: "" }).run(focusPanel),
    ClickedPost: ($) =>
      $.evolve({ panel: Panel.New(), text: "", issue: null, status: "" }).run(focusDraft),
    ClickedEdit: ($, { note }) =>
      $.evolve({ panel: Panel.Edit({ note }), text: note.text, issue: null, status: "" }).run(
        focusDraft,
      ),
    ClickedRemove: ($, { note }) =>
      $.evolve({ panel: Panel.Remove({ note }), issue: null, status: "" }).run(focusCancel),
    ChangedText: ($, { text }) =>
      $.model.saving || $.model.retry !== null
        ? $.model
        : $.evolve({ text, issue: $.model.issue === "invalid" ? null : $.model.issue }),
    SubmittedAnnouncement: ($) => {
      const { panel, text, online, saving, retry, issue } = $.model;

      if (
        panel === null ||
        Panel.guards.List(panel) ||
        !online ||
        saving ||
        retry !== null ||
        issue === "changed"
      )
        return $.model;

      if (!Panel.guards.Remove(panel) && !validText(text))
        return $.evolve({ issue: "invalid" }).run(focusDraft);

      const notes = currentList($.queries.notes);

      if ("note" in panel) {
        if (notes === undefined) return $.model;

        if (notes.find(({ id }) => id === panel.note.id)?.version !== panel.note.version)
          return $.evolve({ issue: "changed" }).run(focusFeedback);
      }

      const write = Panel.guards.New(panel)
        ? Write.Create({ id: null, text })
        : Panel.guards.Edit(panel)
          ? Write.Edit({ id: panel.note.id, version: panel.note.version, text })
          : Write.Remove({ id: panel.note.id, version: panel.note.version });

      return $.evolve({ saving: true, issue: null, status: "" }).run(save(write));
    },
    ClickedPin: ($, { note }) => {
      const { panel, online, saving, retry } = $.model;
      const current = currentList($.queries.notes)?.find(({ id }) => id === note.id);

      if (!Panel.guards.List(panel) || !online || saving || retry !== null || current === undefined)
        return $.model;

      if (current.version !== note.version)
        return $.evolve({ issue: "changed", status: "" }).run(focusFeedback);

      return $.evolve({ pinning: note.id, saving: true, issue: null, status: "" }).run(
        save(Write.Pin({ id: note.id, version: note.version, pinned: !note.pinned })),
      );
    },
    ClickedReview: ($, { note, keepDraft }) => {
      const { panel, text, issue, online, saving, retry } = $.model;

      if (panel === null || !online || saving || retry !== null) return $.model;

      if (Panel.guards.New(panel)) {
        return issue === "changed" && note === null
          ? $.evolve({ issue: null }).run(focusDraft)
          : $.model;
      }

      const notes = currentList($.queries.notes);
      const selected = selectedNote(panel);

      if (notes === undefined || selected === undefined) return $.model;
      const latest = notes.find(({ id }) => id === selected.id);

      if (
        latest?.id !== note?.id ||
        latest?.version !== note?.version ||
        latest?.version === selected.version
      )
        return $.model;

      if (Panel.guards.Edit(panel)) {
        if (latest !== undefined)
          return $.evolve({
            panel: Panel.Edit({ note: latest }),
            text: keepDraft && dirty(panel, text) ? text : latest.text,
            issue: null,
          }).run(focusDraft);

        if (keepDraft && dirty(panel, text))
          return $.evolve({ panel: Panel.New(), issue: null }).run(focusDraft);
      }

      return latest === undefined
        ? $.evolve({
            panel: Panel.List(),
            text: "",
            issue: null,
            status: "Announcement already removed.",
          }).run(focusPanel)
        : $.evolve({ panel: Panel.Remove({ note: latest }), issue: null }).run(focusCancel);
    },
    ClickedRetryLoading: ($) =>
      $.model.online && AsyncResult.isFailure($.queries.notes)
        ? $.run(RefreshAnnouncements.make())
        : $.model,
    ClickedRetry: ($) => {
      const { online, saving, retry } = $.model;

      return online && !saving && retry !== null
        ? $.evolve({ saving: true, issue: null }).run(save(retry))
        : $.model;
    },
    StoppedRetrying: ($) =>
      $.model.saving || $.model.retry === null
        ? $.model
        : $.evolve({
            panel: Panel.List(),
            text: "",
            retry: null,
            issue: null,
            status: "Check the shared list for your change.",
          }).run(RefreshAnnouncements.make(), focusPanel),
    RefreshedAnnouncements: ($) => $.run(RefreshAnnouncements.make()),
    ChangedConnectivity: ($, { online }) => {
      const next = $.evolve({ online });

      return online && !$.model.online ? next.run(RefreshAnnouncements.make()) : next;
    },
    ChangedVisibility: ($, { visible }) => {
      const next = $.evolve({ visible });

      return visible && !$.model.visible && !$.queries.notes.waiting
        ? next.run(RefreshAnnouncements.make())
        : next;
    },
    SavedAnnouncement: ($, { action }) =>
      $.evolve({
        panel: Panel.List(),
        text: "",
        saving: false,
        pinning: null,
        retry: null,
        issue: null,
        status: savedText[action],
      }).run(focusPanel),
    FailedAnnouncement: ($, { write, issue }) =>
      $.evolve({
        saving: false,
        pinning: null,
        retry: issue === "unconfirmed" ? write : null,
        issue,
      }).run(focusFeedback),
  },
  subscriptions: ({ model }) => [
    HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
    HtmlSubscription.onVisibility((visible) => Message.ChangedVisibility({ visible })),
    model.visible &&
      Subscription.make(
        "announcements-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.RefreshedAnnouncements())),
      ),
  ],
  view: (h, model) => {
    const { panel, text, online, saving, retry, issue, status, pinning } = model;
    const result = h.queries.notes;
    const cached = shownReadValue(result);
    const notes = cached ?? [];
    const pinned = notes.filter((note) => note.pinned);
    const preview = pinned.length > 0 ? pinned.slice(0, 2) : notes.slice(0, 1);
    const shown = panel ?? model.closing;
    const list = shown !== null && Panel.guards.List(shown);
    const compose = shown !== null && (Panel.guards.New(shown) || Panel.guards.Edit(shown));
    const removing = shown !== null && Panel.guards.Remove(shown);
    const selected = shown === null ? undefined : selectedNote(shown);
    const latest = notes.find(({ id }) => id === selected?.id);
    const hasDraft = panel !== null && dirty(panel, text);

    const changed =
      panel !== null &&
      (issue === "changed" ||
        (retry === null &&
          !saving &&
          selected !== undefined &&
          cached !== undefined &&
          latest?.version !== selected.version));

    const locked = saving || retry !== null;
    const readFailed = presentRead(result).state === "error";
    const showListTrigger = notes.length > 0 || readFailed;
    const current = currentList(result);

    const reviewDisabled =
      !online ||
      (selected !== undefined && (current === undefined || latest?.version === selected.version));

    const canSubmit =
      online && !locked && !changed && (selected === undefined || current !== undefined);

    const headingId = h.id("announcements-heading");
    const postId = h.id("post-announcement");
    const viewId = h.id("view-announcements");
    const panelNameId = h.id("announcements-panel-name");
    const dialogId = h.props.dialogId ?? h.id("announcements-dialog");
    const panelTitle = shown === null ? title.List : title[shown._tag];

    const feedbackText =
      issue === "unconfirmed"
        ? "The change may have gone through. Retry to send the same request."
        : issue === "invalid" || !changed
          ? ""
          : list
            ? "This announcement changed elsewhere. Check the current list before trying again."
            : selected === undefined
              ? "This post could not use its original ID. Review your draft to try a new post."
              : cached !== undefined && latest === undefined
                ? "This announcement was removed elsewhere."
                : "This announcement changed elsewhere. Review the current version.";

    const hidden = h.props.hidden === true;

    const trigger = (post: boolean) => (element: ButtonElement<typeof Message.Type>) =>
      DialogTrigger(h, {
        element,
        props: { open: panel !== null && model.openedByPost === post, popupId: dialogId },
        onPress: ({ method }) => Message.OpenedDialog({ post, method }),
      });

    const postTrigger = Button(h, {
      id: postId,
      label: "Post",
      accessibleLabel: "Post announcement",
      part: trigger(true),
    });

    const viewTrigger =
      (showListTrigger || panel !== null) &&
      Button(h, {
        id: viewId,
        label: notes.length > 0 ? `View all (${notes.length})` : "View announcements",
        variant: "quiet",
        part: trigger(false),
      });

    const retryLoading =
      readFailed &&
      (list || selected !== undefined) &&
      Button(h, {
        label: "Try again",
        onPress: Message.ClickedRetryLoading(),
        disabled: !online,
        pending: readWaiting(result),
      });

    const retryChange =
      retry !== null &&
      Button(h, {
        label: "Retry change",
        onPress: Message.ClickedRetry(),
        disabled: !online,
        pending: saving,
      });

    const stopRetrying =
      retry !== null &&
      Button(h, {
        label: compose ? "Discard draft and stop retrying" : "Stop retrying",
        onPress: Message.StoppedRetrying(),
        disabled: saving,
      });

    const postInList =
      list &&
      Button(h, {
        label: "Post",
        accessibleLabel: "Post announcement",
        onPress: Message.ClickedPost(),
        disabled: locked,
      });

    const noteText = (value: string, id?: string, compact = false) =>
      h.div.class(compact ? "announcement-preview" : "announcement-text").children(
        Text(h, {
          element: (id === undefined ? h.p : h.p.id(id)).attr("dir", "auto"),
          strong: compact,
          children: [value],
        }),
      );

    const noteRows =
      list &&
      notes.length > 0 &&
      Stack(h, {
        element: h.ul,
        gap: "small",
        children: notes.map((note) => {
          const id = h.id(`announcement-${note.id}`);
          const name = noteName(notes, note);
          const stale = !online || current === undefined;
          const pinLabel = note.pinned ? "Unpin" : "Pin";
          const pinBadge = note.pinned && Badge(h, { label: "Pinned", tone: "accent" });

          const edit = IconButton(h, {
            icon: pencil,
            label: `Edit ${name}`,
            variant: "quiet",
            onPress: Message.ClickedEdit({ note }),
            disabled: locked,
          });

          const pin = Button(h, {
            label: pinLabel,
            accessibleLabel: `${pinLabel} ${name}`,
            variant: "quiet",
            onPress: Message.ClickedPin({ note }),
            disabled: locked || stale,
            pending: pinning === note.id,
          });

          const remove = Button(h, {
            label: "Remove",
            accessibleLabel: `Remove ${name}`,
            variant: "quiet",
            onPress: Message.ClickedRemove({ note }),
            disabled: locked || stale,
          });

          return h.li.key(note.id).children(
            Card(h, {
              children: [
                pinBadge,
                noteText(note.text, id),
                Row(h, {
                  element: h.div.attr("aria-labelledby", id).attr("role", "group"),
                  gap: "xsmall",
                  children: [edit, pin, remove],
                }),
              ],
            }),
          );
        }),
      });

    const feedbackAlert =
      feedbackText !== "" && Alert(h, { tone: "warning", message: feedbackText });

    const reviewOffered = changed && !list && !locked;
    const latestPinBadge = latest?.pinned === true && Badge(h, { label: "Pinned", tone: "accent" });

    const reviewCurrent =
      reviewOffered &&
      shown !== null &&
      (latest !== undefined || !Panel.guards.Edit(shown) || !hasDraft) &&
      Button(h, {
        label: Panel.guards.New(shown)
          ? "Review draft for a new post"
          : latest === undefined
            ? "Back to announcements"
            : compose
              ? "Use current text"
              : "Review current version",
        onPress: Message.ClickedReview({ note: latest ?? null, keepDraft: false }),
        disabled: reviewDisabled,
      });

    const reviewKeep =
      reviewOffered &&
      shown !== null &&
      Panel.guards.Edit(shown) &&
      hasDraft &&
      Button(h, {
        label: latest === undefined ? "Keep draft as a new post" : "Keep my draft",
        onPress: Message.ClickedReview({ note: latest ?? null, keepDraft: true }),
        disabled: reviewDisabled,
      });

    const draftField =
      compose &&
      Field(h, {
        key: "announcement",
        label: "Announcement",
        error: issue === "invalid" ? "Enter an announcement of up to 1,000 characters." : undefined,
        control: (field) =>
          Textarea(h, {
            field,
            ref: DraftInput,
            value: text,
            rows: 4,
            maxLength: 1000,
            required: true,
            readOnly: locked,
            onInput: (value) => Message.ChangedText({ text: value }),
          }),
      });

    const progress = saving ? "Saving…" : !online ? "Offline. Reconnect to send changes." : status;

    const notice = hidden
      ? ["Announcements are hidden on this display. You can finish here before closing.", progress]
          .filter(Boolean)
          .join(" ")
      : progress;

    const content = h.div
      .ref(PanelContent)
      .class("announcements-panel")
      .onMount(KeepFocusThroughMove())
      .attrs({ role: "group", "aria-labelledby": panelNameId, tabindex: "-1" })
      .children(
        h.span.id(panelNameId).attr("hidden", "").children(panelTitle),
        Stack(h, {
          children: [
            notice === ""
              ? HiddenText(h, { element: h.p.attr("role", "status"), children: [notice] })
              : Text(h, { element: h.p.attr("role", "status"), tone: "muted", children: [notice] }),
            feedbackAlert &&
              h.div
                .ref(Feedback)
                .class("announcement-feedback")
                .attrs({ role: "alert", tabindex: "-1" })
                .children(feedbackAlert),
            retryLoading &&
              Alert(h, {
                tone: "warning",
                message: "Couldn’t refresh announcements.",
                action: retryLoading,
              }),
            retryChange &&
              Row(h, {
                element: h.div.key("retry"),
                gap: "small",
                children: [retryChange, stopRetrying],
              }),
            list && Row(h, { children: [postInList] }),
            list &&
              notes.length === 0 &&
              !readFailed &&
              Text(h, {
                children: [
                  AsyncResult.isInitial(result)
                    ? "Loading announcements…"
                    : "No announcements yet.",
                ],
              }),
            list &&
              notes.length > 1 &&
              Text(h, {
                tone: "muted",
                size: "caption",
                children: ["Today shows up to two pinned notes, or one note when none are pinned."],
              }),
            noteRows,
            reviewOffered &&
              Stack(h, {
                element: h.div.key(latest?.version ?? "announcement-review"),
                gap: "small",
                children: [
                  latest !== undefined &&
                    latest.version !== selected?.version &&
                    Card(h, {
                      children: [
                        Text(h, { strong: true, children: ["Current announcement"] }),
                        noteText(latest.text),
                        latestPinBadge,
                      ],
                    }),
                  Row(h, { gap: "small", children: [reviewCurrent, reviewKeep] }),
                ],
              }),
            draftField,
            removing &&
              Text(h, { children: ["This removes the announcement from every display."] }),
            removing && selected && Card(h, { children: [noteText(selected.text)] }),
          ],
        }),
      );

    const panelActions = (close: DialogPart<typeof Message.Type>) => {
      if (list) {
        const closeList = Button(h, {
          key: "close",
          label: "Close",
          part: close,
          disabled: locked,
        });

        return [closeList];
      }

      if (!compose && !removing) return [];

      const cancel = Button(h, {
        key: "cancel",
        ref: removing ? CancelRemoval : undefined,
        label: hasDraft ? "Discard draft" : "Cancel",
        onPress: Message.ClickedList(),
        disabled: locked,
      });

      const submit = Button(h, {
        key: "submit",
        label: removing ? "Remove" : selected === undefined ? "Post" : "Save",
        accessibleLabel: removing
          ? "Remove announcement"
          : selected === undefined
            ? undefined
            : "Save changes",
        variant: removing ? "danger" : "primary",
        type: "submit",
        disabled: !canSubmit,
        pending: saving && retry === null,
      });

      return [cancel, submit];
    };

    const dialog = Dialog(h, {
      id: dialogId,
      open: panel !== null,
      title: panelTitle,
      triggerId: hidden
        ? h.props.fallbackFocusId
        : showListTrigger && !model.openedByPost
          ? viewId
          : postId,
      openMethod: model.openMethod,
      keepOpenOnOutsidePress: true,
      onClose: Message.RequestedClose(),
      onSubmit: Message.SubmittedAnnouncement(),
      children: [
        content,
        DiscardQuestion(h, {
          open: model.asking,
          onKeep: Message.ClickedKeepEditing(),
          onDiscard: Message.ClickedDiscard(),
        }),
      ],
      actions: panelActions,
    });

    return h.section
      .class(hidden && "today-announcements-hidden")
      .attrs({
        "aria-labelledby": hidden ? undefined : headingId,
        "data-prevent-idle": panel !== null || saving ? "" : undefined,
      })
      .children(
        (!hidden || panel !== null) && reportReadOutage(h, [result], panel !== null),
        !hidden &&
          Card(h, {
            children: [
              Row(h, {
                element: h.header,
                justify: "between",
                gap: "small",
                children: [
                  Heading(h, { level: 2, id: headingId, children: ["Announcements"] }),
                  Row(h, { gap: "xsmall", children: [postTrigger, viewTrigger] }),
                ],
              }),
              readFailed &&
                Text(h, {
                  element: h.p.attr("role", "status"),
                  tone: "muted",
                  children: [
                    cached === undefined
                      ? "Couldn’t load announcements."
                      : "Announcements may be out of date.",
                  ],
                }),
              preview.length > 0 &&
                Grid(h, {
                  element: h.ul,
                  minColumn: "medium",
                  gap: "small",
                  children: preview.map((note) =>
                    Stack(h, {
                      element: h.li.key(note.id),
                      gap: "xsmall",
                      children: [
                        note.pinned && Badge(h, { label: "Pinned", tone: "accent" }),
                        noteText(note.text.trimStart(), undefined, true),
                      ],
                    }),
                  ),
                }),
            ],
          }),
        dialog,
      );
  },
});

/** Query and commands over the provided announcements API. */
export const todayAnnouncementsDataLayer = Layer.mergeAll(
  ListAnnouncements.layer,
  RefreshAnnouncements.layer,
  WriteAnnouncement.layer,
);

export const TodayAnnouncements = TodayAnnouncementsNoDeps.pipe(
  Component.provide(todayAnnouncementsDataLayer.pipe(Layer.provide(AnnouncementsApi.layer))),
  Component.provide(HouseholdChanges.layer),
);
