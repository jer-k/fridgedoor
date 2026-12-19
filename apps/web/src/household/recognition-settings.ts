import {
  GetRecognitionReview,
  type RecognitionReadFailed,
  type RecognitionReview,
} from "#queries/recognition-review";
import { SectionHeader } from "#components/section-header";
import { TaskRecognition, TaskRecognitionWrite } from "@fridgedoor/domain/task-recognition";
import { DateTime, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { MembersApi, TaskRecognitionApi, TasksApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./recognition-settings.css";

const ReviewVersion = Schema.Struct({
  completionVersion: TaskRecognition.fields.completionVersion,
  recognitionVersion: TaskRecognition.fields.recognitionVersion,
});

const Selection = Schema.Struct({
  payload: TaskRecognitionWrite,
  completedAt: TaskRecognition.fields.completedAt,
  taskTitle: Schema.String,
  taskVersion: Schema.String,
  memberName: Schema.String,
  memberVersion: Schema.String,
});

type Selection = typeof Selection.Type;

const Phase = Schema.Literals(["reviewing", "saving", "confirmed", "changed", "unconfirmed"]);

type Phase = typeof Phase.Type;

const Message = UiSchema.TaggedEnum({
  RequestedOpenReview: {},
  RequestedCloseReview: {},
  ClickedReviewCompletion: ReviewVersion.fields,
  ClickedBack: {},
  ClickedSetStar: { ...ReviewVersion.fields, retry: Schema.Boolean },
  ClickedRefresh: {},
  ReceivedHouseholdChange: {},
  ConfirmedStarWrite: {},
  RejectedStarWrite: {},
  UnconfirmedStarWrite: {},
});

class RefreshRecognition extends Command.Service<RefreshRecognition>()(
  "household/RefreshRecognition",
  { invalidates: () => [GetRecognitionReview] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class SetStar extends Command.Service<SetStar>()("household/SetStar", {
  args: { payload: TaskRecognitionWrite },
  success: Message,
  invalidates: () => [GetRecognitionReview],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TaskRecognitionApi,
      (api) =>
        ({ payload }) =>
          api.taskRecognition.set({ payload }).pipe(
            Effect.timeout("8 seconds"),
            Effect.match({
              onSuccess: () => Message.ConfirmedStarWrite(),
              onFailure: (error) =>
                Predicate.isTagged(error, "Conflict") || Predicate.isTagged(error, "NotFound")
                  ? Message.RejectedStarWrite()
                  : Message.UnconfirmedStarWrite(),
            }),
          ),
    ),
  );
}

const DialogHeading = Html.ref("RecognitionDialogHeading", "h2");

const ReviewHeading = Html.ref("RecognitionReviewHeading", "h3");

const ReviewButton = Html.ref("RecognitionReviewButton", "button");

type ReviewResult = AsyncResult.AsyncResult<RecognitionReview, RecognitionReadFailed>;

const settled = (result: ReviewResult) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

const sameVersion = (a: typeof ReviewVersion.Type, b: typeof ReviewVersion.Type) =>
  a.completionVersion === b.completionVersion && a.recognitionVersion === b.recognitionVersion;

function currentCompletion(data: RecognitionReview | undefined, selection: Selection) {
  if (data === undefined) return;

  const { payload, memberVersion, taskVersion } = selection;
  const member = data.members.find(({ id }) => id === payload.memberId);
  const task = data.tasks.find(({ id }) => id === payload.taskId);

  if (member?.version !== memberVersion || task?.version !== taskVersion) return;

  return data.completions.find(
    (record) =>
      record.completionVersion === payload.completionVersion &&
      record.taskId === payload.taskId &&
      record.occurrenceKey === payload.occurrenceKey &&
      record.partOfDay === payload.partOfDay &&
      record.memberId === payload.memberId,
  );
}

function canSet(current: TaskRecognition | undefined, { payload }: Selection, phase: Phase) {
  if (current === undefined) return false;

  const unchanged = current.recognitionVersion === payload.recognitionVersion;

  return (
    (phase === "reviewing" && unchanged) ||
    (phase === "unconfirmed" && (unchanged || (current.starredAt !== null) === payload.starred))
  );
}

const partNames = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

function CompletionDetails(
  h: Html.H<typeof Message.Type>,
  title: string,
  member: string,
  completedAt: string,
  partOfDay: TaskRecognition["partOfDay"],
  timeZone: string | null,
) {
  const date = DateTime.make(completedAt);

  return h.div.class("recognition-details").children(
    h.strong(title),
    h.span(member),
    h.span.class("recognition-timestamp").children(
      "Completed ",
      Option.isSome(date) && timeZone !== null
        ? h.time.attr("datetime", completedAt).children(
            DateTime.format(date.value, {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone,
            }),
          )
        : "at an unavailable time",
    ),
    h.span
      .class("recognition-timestamp")
      .children(partOfDay === null ? "No set part of day" : partNames[partOfDay]),
  );
}

const stars = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

const credit = ({ starredAt }: TaskRecognition) =>
  starredAt === null ? "0 stars credited" : "1 star credited";

const unavailableMember = (id: string) => `Unavailable member (${id})`;

function StarButton(
  h: Html.H<typeof Message.Type>,
  { payload }: Selection,
  enabled: boolean,
  retry: boolean,
) {
  const label = payload.starred
    ? retry
      ? "Retry award"
      : "Award 1 star"
    : retry
      ? "Retry removal"
      : "Remove star";

  return h.button
    .class("editor-button editor-primary")
    .attrs({
      type: "button",
      "aria-disabled": enabled ? undefined : "true",
    })
    .on(
      "click",
      Message.ClickedSetStar({
        completionVersion: payload.completionVersion,
        recognitionVersion: payload.recognitionVersion,
        retry,
      }),
    )
    .children(label);
}

function ReviewList(
  h: Html.H<typeof Message.Type>,
  data: RecognitionReview,
  waiting: boolean,
  timeZone: string | null,
) {
  const members = new Map(data.members.map((member) => [member.id, member.name]));
  const tasks = new Map(data.tasks.map((task) => [task.id, task.title]));
  const totals = new Map(data.members.map(({ id }) => [id, 0]));

  for (const { memberId, starredAt } of data.completions) {
    totals.set(memberId, (totals.get(memberId) ?? 0) + (starredAt === null ? 0 : 1));
  }

  return h.div
    .class("recognition-list")
    .attr("aria-busy", waiting ? "true" : "false")
    .children(
      h.h3("Stars by member"),
      totals.size === 0
        ? h.p("No household members to show.")
        : h.ul
            .attrs({ role: "list", "aria-label": "Stars by member" })
            .children(
              Array.from(totals, ([id, count]) =>
                h.li
                  .key(id)
                  .children(
                    h.span(members.get(id) ?? unavailableMember(id)),
                    h.strong(stars(count)),
                  ),
              ),
            ),
      h.h3("Completed personal tasks"),
      data.completions.length === 0
        ? h.p("No new personal task completions to review yet.")
        : h.ul.attrs({ role: "list", "aria-label": "Completed personal tasks" }).children(
            data.completions.map((record) => {
              const {
                taskId,
                memberId,
                completedAt,
                partOfDay,
                completionVersion,
                recognitionVersion,
              } = record;

              const title = tasks.get(taskId);
              const name = members.get(memberId);
              const detailsId = h.id(`completion-${completionVersion}`);

              return h.li.key(completionVersion).children(
                h.div
                  .id(detailsId)
                  .children(
                    CompletionDetails(
                      h,
                      title ?? "Unavailable task",
                      name ?? unavailableMember(memberId),
                      completedAt,
                      partOfDay,
                      timeZone,
                    ),
                    h.p.class("recognition-credit").children(credit(record)),
                  ),
                title === undefined || name === undefined
                  ? null
                  : h.button
                      .ref(ReviewButton.at(completionVersion))
                      .class("editor-button")
                      .attrs({
                        type: "button",
                        "aria-label": `Review ${title} for ${name}`,
                        "aria-describedby": detailsId,
                        "aria-disabled": waiting ? "true" : undefined,
                      })
                      .on(
                        "click",
                        Message.ClickedReviewCompletion({ completionVersion, recognitionVersion }),
                      )
                      .children("Review"),
              );
            }),
          ),
    );
}

function SelectionDetails(
  h: Html.H<typeof Message.Type>,
  selection: Selection,
  phase: Phase,
  result: ReviewResult,
  current: TaskRecognition | undefined,
  timeZone: string | null,
) {
  const { payload, taskTitle, memberName, completedAt } = selection;

  const changed =
    phase === "changed" || (settled(result) !== undefined && !canSet(current, selection, phase));

  return h.div.children(
    h.h3
      .ref(ReviewHeading)
      .attr("tabindex", "-1")
      .children(payload.starred ? "Award one star?" : "Remove this star?"),
    CompletionDetails(h, taskTitle, memberName, completedAt, payload.partOfDay, timeZone),
    current && h.p.class("recognition-credit").children(credit(current)),
    phase === "saving"
      ? h.p.attr("role", "status").children("Saving…")
      : phase === "confirmed"
        ? h.p.attr("role", "status").children(payload.starred ? "Star awarded." : "Star removed.")
        : changed
          ? h.p
              .attr("role", "alert")
              .children("This review changed. Go back and review the current completion.")
          : phase === "unconfirmed" && [
              h.p
                .attr("role", "alert")
                .children("Couldn’t confirm the change. You can retry the same request."),
              StarButton(h, selection, canSet(current, selection, phase), true),
            ],
  );
}

export const RecognitionSettingsNoDeps = Html.component({
  name: "RecognitionSettings",
  props: Schema.Struct({ wall: Schema.Boolean, timeZone: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({ open: Schema.Boolean, selected: Schema.NullOr(Selection), phase: Phase }),
  message: Message,
  restore: false,
  queries: {
    review: { query: GetRecognitionReview, args: ({ model }) => (model.open ? {} : undefined) },
  },
}).make({
  init: () => ({ open: false, selected: null, phase: "reviewing" }),
  subscriptions: ({ model }) => [
    model.open &&
      Subscription.make(
        "recognition-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
  ],
  update: {
    RequestedOpenReview: ($) => $.evolve({ open: true }),
    RequestedCloseReview: ($) =>
      $.model.phase === "saving"
        ? $.model
        : $.evolve({ open: false, selected: null, phase: "reviewing" }),
    ClickedReviewCompletion: ($, version) => {
      const data = settled($.queries.review);

      if (!$.model.open || $.model.selected !== null || data === undefined) return $.model;

      const record = data.completions.find((record) => sameVersion(record, version));

      if (record === undefined) return $.model;

      const {
        taskId,
        occurrenceKey,
        partOfDay,
        memberId,
        completionVersion,
        recognitionVersion,
        completedAt,
        starredAt,
      } = record;

      const task = data.tasks.find(({ id }) => id === taskId);
      const member = data.members.find(({ id }) => id === memberId);

      if (task === undefined || member === undefined) return $.model;

      return $.evolve({
        selected: {
          payload: {
            taskId,
            occurrenceKey,
            partOfDay,
            memberId,
            completionVersion,
            recognitionVersion,
            starred: starredAt === null,
          },
          completedAt,
          taskTitle: task.title,
          taskVersion: task.version,
          memberName: member.name,
          memberVersion: member.version,
        },
        phase: "reviewing",
      }).run(HtmlCommand.focus(ReviewHeading, () => Component.noop));
    },
    ClickedBack: ($) => {
      const { selected, phase } = $.model;

      if (selected === null || phase === "saving") return $.model;

      const current = currentCompletion(settled($.queries.review), selected);

      return $.evolve({ selected: null, phase: "reviewing" }).run(
        current === undefined
          ? HtmlCommand.focus(DialogHeading, () => Component.noop)
          : HtmlCommand.focus(ReviewButton.at(current.completionVersion), () => Component.noop),
      );
    },
    ClickedSetStar: ($, version) => {
      const { selected, phase } = $.model;

      if (selected === null || !sameVersion(selected.payload, version)) return $.model;

      if (version.retry !== (phase === "unconfirmed")) return $.model;

      if (!canSet(currentCompletion(settled($.queries.review), selected), selected, phase))
        return $.model;

      const step = $.evolve({ phase: "saving" }).run(
        SetStar.make({ payload: selected.payload }).pipe(Command.afterRefetch("5 seconds")),
      );

      return version.retry
        ? step.run(HtmlCommand.focus(ReviewHeading, () => Component.noop))
        : step;
    },
    ClickedRefresh: ($) => ($.model.open ? $.run(RefreshRecognition.make()) : $.model),
    ReceivedHouseholdChange: ($) => ($.model.open ? $.run(RefreshRecognition.make()) : $.model),
    ConfirmedStarWrite: ($) => $.evolve({ phase: "confirmed" }),
    RejectedStarWrite: ($) => $.evolve({ phase: "changed" }),
    UnconfirmedStarWrite: ($) => $.evolve({ phase: "unconfirmed" }),
  },
  view: (h, { open, selected, phase }) => {
    const headingId = h.id("household-stars-heading");
    const density = h.props.wall ? "wall" : undefined;
    const review = h.queries.review;
    const current = selected === null ? undefined : currentCompletion(settled(review), selected);
    const busy = phase === "saving";

    const refresh = h.button
      .class("editor-button")
      .attr("type", "button")
      .on("click", Message.ClickedRefresh())
      .children("Refresh");

    return h.section
      .class("settings-panel recognition-settings")
      .attrs({ "aria-labelledby": headingId, "data-density": density })
      .children(
        Dialog(h, {
          props: { open, disablePointerDismissal: true },
          onEmit: {
            RequestedOpen: () => Message.RequestedOpenReview(),
            RequestedClose: () => Message.RequestedCloseReview(),
            Settled: () => undefined,
          },
          view: (dialog) =>
            h.div(
              SectionHeader(h, {
                title: "Household stars",
                level: 2,
                headingId,
                action: dialog
                  .trigger(h.button.class("editor-button editor-primary"))
                  .children("Review stars"),
              }),
              dialog.portal(h.div)?.children(
                dialog.backdrop(h.div.class("editor-backdrop")),
                dialog.viewport(h.div.class("editor-viewport")).children(
                  dialog
                    .popup(h.div.class("editor-panel recognition-dialog"))
                    .attr("data-density", density)
                    .children(
                      h.header.class("recognition-header").children(
                        dialog
                          .initialFocus(
                            dialog.title(h.h2.ref(DialogHeading).attr("tabindex", "-1")),
                          )
                          .children("Household stars"),
                        dialog
                          .close(h.button.class("editor-button"))
                          .attr("aria-disabled", busy ? "true" : undefined)
                          .children("Close"),
                      ),
                      h.div.class("recognition-content").children(
                        selected === null &&
                          dialog
                            .description(h.p.class("recognition-timestamp"))
                            .children(
                              "Personal tasks completed after the household server upgrade appear here.",
                            ),
                        selected &&
                          SelectionDetails(h, selected, phase, review, current, h.props.timeZone),
                        AsyncResult.match(review, {
                          onInitial: () =>
                            h.p.attr("role", "status").children("Loading completions…"),
                          onFailure: () =>
                            h.p
                              .attr("role", "alert")
                              .children("Couldn’t load completions, tasks, and members."),
                          onSuccess: ({ value, waiting }) =>
                            selected === null
                              ? ReviewList(h, value, waiting, h.props.timeZone)
                              : waiting &&
                                !busy &&
                                h.p
                                  .attr("role", "status")
                                  .children("Checking the current completion…"),
                        }),
                      ),
                      h.div.class("recognition-actions").children(
                        selected !== null &&
                          h.button
                            .class("editor-button")
                            .attrs({ type: "button", "aria-disabled": busy ? "true" : undefined })
                            .on("click", Message.ClickedBack())
                            .children("Back"),
                        selected === null || AsyncResult.isFailure(review)
                          ? refresh
                          : StarButton(
                              h,
                              selected,
                              phase === "reviewing" && canSet(current, selected, phase),
                              false,
                            ),
                      ),
                    ),
                ),
              ),
            ),
        }),
      );
  },
});

export const RecognitionSettings = RecognitionSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetRecognitionReview.layer,
      RefreshRecognition.layer,
      SetStar.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([MembersApi.layer, TaskRecognitionApi.layer, TasksApi.layer])),
  ),
);
