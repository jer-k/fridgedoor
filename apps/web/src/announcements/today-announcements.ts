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
import { Button, Dialog, DialogDismissReason } from "effect/ui/kit";
import { AnnouncementsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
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
  OpenedDialog: { post: Schema.Boolean },
  RequestedClose: { reason: DialogDismissReason },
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

const PanelHeading = Html.ref("AnnouncementsHeading", "h2");

const Feedback = Html.ref("AnnouncementFeedback", "p");

const CancelRemoval = Html.ref("CancelRemoval", "button");

const focusDraft = HtmlCommand.focus(DraftInput, () => Component.noop);

const focusHeading = HtmlCommand.focus(PanelHeading, () => Component.noop);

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
        Effect.timeout("6 seconds"),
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
  WriteAnnouncement.make({ write }).pipe(Command.afterRefetch("6 seconds"));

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

function action(
  h: Html.H<typeof Message.Type>,
  label: string,
  message: typeof Message.Type,
  disabled = false,
) {
  return Button(h, {
    element: h.button.class("editor-button"),
    props: { disabled, focusableWhenDisabled: true },
    onPress: message,
  }).children(label);
}

export const TodayAnnouncementsNoDeps = Html.component({
  name: "TodayAnnouncements",
  props: Schema.Struct({
    hidden: Schema.optional(Schema.Boolean),
    dialogId: Schema.optional(Schema.String),
  }),
  restore: false,
  model: Schema.Struct({
    panel: Schema.NullOr(Panel),
    text: Schema.String,
    online: Schema.Boolean,
    visible: Schema.Boolean,
    saving: Schema.Boolean,
    retry: Schema.NullOr(Write),
    issue: Schema.NullOr(Issue),
    status: Schema.String,
  }),
  message: Message,
  queries: { notes: { query: ListAnnouncements, args: () => ({}) } },
}).make({
  init: () => ({
    panel: null,
    text: "",
    online: true,
    visible: false,
    saving: false,
    retry: null,
    issue: null,
    status: "",
  }),
  update: {
    OpenedDialog: ($, { post }) =>
      $.evolve({ panel: post ? Panel.New() : Panel.List(), text: "", issue: null, status: "" }),
    RequestedClose: ($, { reason }) => {
      const { panel, saving, retry, text } = $.model;

      if (panel === null || saving || retry !== null) return $.model;

      if (reason !== "close-press" && dirty(panel, text)) return $.model;

      return $.evolve({ panel: null, text: "", issue: null, status: "" });
    },
    ClickedList: ($) =>
      $.evolve({ panel: Panel.List(), text: "", issue: null, status: "" }).run(focusHeading),
    ClickedPost: ($) =>
      $.evolve({ panel: Panel.New(), text: "", issue: null, status: "" }).run(focusDraft),
    ClickedEdit: ($, { note }) =>
      $.evolve({ panel: Panel.Edit({ note }), text: note.text, issue: null, status: "" }).run(
        focusDraft,
      ),
    ClickedRemove: ($, { note }) =>
      $.evolve({ panel: Panel.Remove({ note }), issue: null, status: "" }).run(
        HtmlCommand.focus(CancelRemoval, () => Component.noop),
      ),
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

      return $.evolve({ saving: true, issue: null, status: "" }).run(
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
          }).run(focusHeading)
        : $.evolve({ panel: Panel.Remove({ note: latest }), issue: null }).run(
            HtmlCommand.focus(CancelRemoval, () => Component.noop),
          );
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
          }).run(RefreshAnnouncements.make(), focusHeading),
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
        retry: null,
        issue: null,
        status: savedText[action],
      }).run(focusHeading),
    FailedAnnouncement: ($, { write, issue }) =>
      $.evolve({ saving: false, retry: issue === "unconfirmed" ? write : null, issue }).run(
        focusFeedback,
      ),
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
  view: (h, { panel, text, online, saving, retry, issue, status }) => {
    const result = h.queries.notes;
    const cached = shownReadValue(result);
    const notes = cached ?? [];
    const current = currentList(result);
    const pinned = notes.filter((note) => note.pinned);
    const preview = pinned.length > 0 ? pinned.slice(0, 2) : notes.slice(0, 1);
    const list = Panel.guards.List(panel);
    const compose = Panel.guards.New(panel) || Panel.guards.Edit(panel);
    const selected = panel === null ? undefined : selectedNote(panel);
    const latest = notes.find(({ id }) => id === selected?.id);
    const hasDraft = panel !== null && dirty(panel, text);

    const changed =
      issue === "changed" ||
      (retry === null &&
        !saving &&
        selected !== undefined &&
        cached !== undefined &&
        latest?.version !== selected.version);

    const locked = saving || retry !== null;
    const readFailed = presentRead(result).state === "error";
    const showListTrigger = notes.length > 0 || readFailed;

    const reviewDisabled =
      !online ||
      (selected !== undefined && (current === undefined || latest?.version === selected.version));

    const canSubmit =
      online && !locked && !changed && (selected === undefined || current !== undefined);

    const headingId = h.id("announcements-heading");
    const postId = h.id("post-announcement");

    const feedbackText =
      issue === "unconfirmed"
        ? "The change may have gone through. Retry to send the same request."
        : issue === "invalid"
          ? "Enter an announcement of up to 1,000 characters."
          : changed
            ? list
              ? "This announcement changed elsewhere. Check the current list before trying again."
              : selected === undefined
                ? "This post could not use its original ID. Review your draft to try a new post."
                : cached !== undefined && latest === undefined
                  ? "This announcement was removed elsewhere."
                  : "This announcement changed elsewhere. Review the current version."
            : "";

    const hidden = h.props.hidden === true;

    return Dialog(h, {
      props: { id: h.props.dialogId, open: panel !== null, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: ({ triggerId }) => Message.OpenedDialog({ post: triggerId === postId }),
        RequestedClose: ({ reason }) => Message.RequestedClose({ reason }),
        Settled: () => undefined,
      },
      view: (dialog) => {
        const post = dialog.trigger(
          h.button.class("announcement-button").id(postId).attr("aria-label", "Post announcement"),
        );

        return h.section
          .class(hidden ? "today-announcements-hidden" : "today-announcements")
          .attrs({
            "aria-labelledby": hidden ? undefined : headingId,
            "data-compact": preview.length === 0 ? "" : undefined,
            "data-prevent-idle": panel !== null || saving ? "" : undefined,
          })
          .children(
            (!hidden || panel !== null) && reportReadOutage(h, [result], panel !== null),
            !hidden &&
              h.header
                .class("today-announcements-header")
                .children(
                  h.h2.id(headingId).children("Announcements"),
                  h.div
                    .class("today-announcements-actions")
                    .children(
                      (showListTrigger ? post : dialog.finalFocus(post)).children("Post"),
                      (showListTrigger || panel !== null) &&
                        dialog
                          .trigger(h.button.class("announcement-button announcement-view"))
                          .children(
                            notes.length > 0 ? `View all (${notes.length})` : "View announcements",
                          ),
                    ),
                ),
            !hidden &&
              readFailed &&
              h.p
                .class("announcements-status today-announcements-status")
                .attr("role", "status")
                .children(
                  cached === undefined
                    ? "Couldn’t load announcements."
                    : "Announcements may be out of date.",
                ),
            !hidden &&
              preview.length > 0 &&
              h.ul
                .class("today-announcements-preview")
                .children(
                  preview.map((note) =>
                    h.li
                      .key(note.id)
                      .children(
                        note.pinned && h.span.class("announcement-pin").children("Pinned"),
                        h.p
                          .class("announcement-text")
                          .attr("dir", "auto")
                          .children(note.text.trimStart()),
                      ),
                  ),
                ),
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("editor-backdrop")),
              dialog.viewport(h.div.class("editor-viewport")).children(
                dialog.popup(h.div.class("editor-panel announcements-panel")).children(
                  h.header
                    .class("announcements-panel-header")
                    .children(
                      dialog
                        .title(h.h2.ref(PanelHeading).attr("tabindex", "-1"))
                        .children(panel === null ? title.List : title[panel._tag]),
                      list &&
                        dialog
                          .close(h.button.class("editor-button"))
                          .disabled(locked)
                          .children("Close"),
                    ),
                  h.p
                    .class("announcements-status")
                    .attr("role", "status")
                    .children(
                      hidden &&
                        "Announcements are hidden on this display. You can finish here before closing.",
                      hidden && (saving || !online || status !== "") && " ",
                      saving ? "Saving…" : !online ? "Offline. Reconnect to send changes." : status,
                    ),
                  feedbackText !== "" &&
                    h.p
                      .ref(Feedback)
                      .class("announcement-feedback")
                      .attrs({ role: "alert", tabindex: "-1" })
                      .children(feedbackText),
                  readFailed &&
                    (list || selected !== undefined) &&
                    h.div
                      .class("announcements-notice")
                      .children(
                        h.p("Couldn’t refresh announcements."),
                        action(
                          h,
                          "Retry loading",
                          Message.ClickedRetryLoading(),
                          !online || readWaiting(result),
                        ),
                      ),
                  retry !== null &&
                    h.div
                      .class("editor-choices")
                      .children(
                        action(h, "Retry change", Message.ClickedRetry(), !online || saving),
                        action(
                          h,
                          compose ? "Discard draft and stop retrying" : "Stop retrying",
                          Message.StoppedRetrying(),
                          saving,
                        ),
                      ),
                  list &&
                    h.div
                      .class("announcements-list-view")
                      .children(
                        action(h, "Post announcement", Message.ClickedPost(), locked),
                        notes.length === 0 &&
                          !readFailed &&
                          h.p(
                            AsyncResult.isInitial(result)
                              ? "Loading announcements…"
                              : "No announcements yet.",
                          ),
                        notes.length > 1 &&
                          h.p(
                            "Today shows up to two pinned notes, or one note when none are pinned.",
                          ),
                        announcementList(h, notes, locked, !online || current === undefined),
                      ),
                  changed &&
                    !list &&
                    !locked &&
                    h.div
                      .key(latest?.version ?? "announcement-review")
                      .class("announcements-notice")
                      .children(
                        latest !== undefined &&
                          latest.version !== selected?.version &&
                          h.div(
                            h.strong("Current announcement"),
                            h.p
                              .class("announcement-text")
                              .attr("dir", "auto")
                              .children(latest.text),
                            latest.pinned && h.span.class("announcement-pin").children("Pinned"),
                          ),
                        h.div
                          .class("editor-choices")
                          .children(
                            (latest !== undefined || !Panel.guards.Edit(panel) || !hasDraft) &&
                              action(
                                h,
                                Panel.guards.New(panel)
                                  ? "Review draft for a new post"
                                  : latest === undefined
                                    ? "Back to announcements"
                                    : compose
                                      ? "Use current text"
                                      : "Review current version",
                                Message.ClickedReview({ note: latest ?? null, keepDraft: false }),
                                reviewDisabled,
                              ),
                            Panel.guards.Edit(panel) &&
                              hasDraft &&
                              action(
                                h,
                                latest === undefined ? "Keep draft as a new post" : "Keep my draft",
                                Message.ClickedReview({ note: latest ?? null, keepDraft: true }),
                                reviewDisabled,
                              ),
                          ),
                      ),
                  (compose || Panel.guards.Remove(panel)) &&
                    h.form.on("submit", Message.SubmittedAnnouncement()).children(
                      compose
                        ? h.label.class("editor-field").children(
                            "Announcement",
                            dialog
                              .initialFocus(h.textarea)
                              .ref(DraftInput)
                              .attrs({
                                rows: "4",
                                maxlength: "1000",
                                readonly: locked ? "" : undefined,
                                required: "",
                                "aria-invalid": issue === "invalid" ? "true" : undefined,
                              })
                              .value(text)
                              .on("input", ({ value }) => Message.ChangedText({ text: value })),
                          )
                        : h.div(
                            h.p("This removes the announcement from every display."),
                            h.p
                              .class("announcement-text announcement-removal")
                              .attr("dir", "auto")
                              .children(selected?.text),
                          ),
                      h.div.class("editor-actions").children(
                        Button(h, {
                          element: (compose
                            ? h.button
                            : dialog.initialFocus(h.button.ref(CancelRemoval))
                          ).class("editor-button"),
                          props: { disabled: locked, focusableWhenDisabled: true },
                          onPress: Message.ClickedList(),
                        }).children(hasDraft ? "Discard draft" : "Cancel"),
                        Button(h, {
                          element: h.button.class(
                            compose
                              ? "editor-button editor-primary"
                              : "editor-button editor-danger",
                          ),
                          props: {
                            type: "submit",
                            disabled: !canSubmit,
                            focusableWhenDisabled: true,
                          },
                        }).children(
                          Panel.guards.New(panel)
                            ? "Post"
                            : compose
                              ? "Save changes"
                              : "Remove announcement",
                        ),
                      ),
                    ),
                ),
              ),
            ),
          );
      },
    });
  },
});

function announcementList(
  h: Html.H<typeof Message.Type>,
  notes: ReadonlyArray<Announcement>,
  locked: boolean,
  stale: boolean,
) {
  return (
    notes.length > 0 &&
    h.ul.class("announcements-list").children(
      notes.map((note) => {
        const id = h.id(`announcement-${note.id}`);

        return h.li.key(note.id).children(
          note.pinned && h.span.class("announcement-pin").children("Pinned"),
          h.p.id(id).class("announcement-text").attr("dir", "auto").children(note.text),
          h.div
            .class("editor-choices")
            .attr("aria-labelledby", id)
            .attr("role", "group")
            .children(
              action(h, "Edit", Message.ClickedEdit({ note }), locked),
              action(
                h,
                note.pinned ? "Unpin" : "Pin",
                Message.ClickedPin({ note }),
                locked || stale,
              ),
              action(h, "Remove", Message.ClickedRemove({ note }), locked || stale),
            ),
        );
      }),
    )
  );
}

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
