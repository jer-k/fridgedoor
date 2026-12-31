import { Heading } from "#components/ui/heading";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { chevronRight } from "#components/ui/icons/chevron-right";
import {
  GetRecognitionReview,
  type RecognitionReadFailed,
  type RecognitionReview,
} from "../queries/get-recognition-review.ts";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Dialog } from "#components/ui/dialog";
import { List, ListRow } from "#components/ui/list-row";
import { TaskRecognition, TaskRecognitionWrite } from "@fridgedoor/domain/task-recognition";
import { DateTime, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { MembersApi, TaskRecognitionApi, TasksApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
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

const CompletionsHeading = Html.ref("RecognitionCompletionsHeading", "h3");

const ReviewHeading = Html.ref("RecognitionReviewHeading", "h3");

const ReviewButton = Html.ref("RecognitionReviewButton", "button");

const RefreshButton = Html.ref("RecognitionRefreshButton", "button");

/**
 * Keeps focus on the action when a completion's load fails or recovers. The
 * star button stays in the footer, turned off, while Refresh is with the error
 * in the content, so focus moves from one to the other.
 */
const FollowRefresh = Mount.make(
  "FollowRecognitionRefresh",
  { args: { chosen: Schema.Boolean, failed: Schema.Boolean } },
  (content: HTMLElement, _, changes) => {
    let onRefresh = false;
    let onStar = false;
    let wasFailed = false;

    const view = content.ownerDocument.defaultView;

    const remember = ({ target }: Event) => {
      onStar =
        view !== null &&
        target instanceof view.Element &&
        target.closest("[data-recognition-star]") !== null;
      onRefresh =
        view !== null &&
        target instanceof view.Element &&
        target.closest("[data-recognition-refresh]") !== null;
    };

    const follow = Stream.runForEach(changes, ({ chosen, failed }) =>
      Effect.sync(() => {
        const recovered = wasFailed && !failed;
        const broke = !wasFailed && failed;
        wasFailed = failed;

        const popup = content.closest('[role="dialog"]');
        const { activeElement, body } = content.ownerDocument;

        if (!chosen || popup === null) return;

        if (
          broke &&
          onStar &&
          (activeElement === body || activeElement?.closest("[data-recognition-star]"))
        ) {
          content.querySelector<HTMLElement>("[data-recognition-refresh] button")?.focus();
        }

        if (recovered && onRefresh && (activeElement === body || activeElement === popup)) {
          popup.querySelector<HTMLElement>("[data-recognition-star] button")?.focus();
        }
      }),
    );

    const dialog = content.closest('[role="dialog"]') ?? content;

    return Effect.acquireRelease(
      Effect.sync(() => dialog.addEventListener("focusin", remember)),
      () => Effect.sync(() => dialog.removeEventListener("focusin", remember)),
    ).pipe(Effect.andThen(follow), Effect.as(Component.noop));
  },
);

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

  const completed =
    Option.isSome(date) && timeZone !== null
      ? h.time.attr("datetime", completedAt).children(
          DateTime.format(date.value, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone,
          }),
        )
      : "at an unavailable time";

  return Stack(h, {
    gap: "xsmall",
    children: [
      Text(h, { strong: true, children: [title] }),
      Text(h, { children: [member] }),
      Text(h, { tone: "muted", children: ["Completed ", completed] }),
      Text(h, {
        tone: "muted",
        children: [partOfDay === null ? "No set part of day" : partNames[partOfDay]],
      }),
    ],
  });
}

const stars = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

const credit = ({ starredAt }: TaskRecognition) =>
  starredAt === null ? "0 stars credited" : "1 star credited";

const unavailableMember = (id: string) => `Unavailable member (${id})`;

function StarButton(
  h: Html.H<typeof Message.Type>,
  { payload }: Selection,
  { enabled, pending, retry }: { enabled: boolean; pending: boolean; retry: boolean },
) {
  const label = payload.starred
    ? retry
      ? "Retry award"
      : "Award 1 star"
    : retry
      ? "Retry removal"
      : "Remove star";

  return Button(h, {
    label,
    variant: "primary",
    pending,
    disabled: !enabled,
    onPress: Message.ClickedSetStar({
      completionVersion: payload.completionVersion,
      recognitionVersion: payload.recognitionVersion,
      retry,
    }),
  });
}

function Status(h: Html.H<typeof Message.Type>, message: string) {
  return Text(h, { element: h.p.key("status").attr("role", "status"), children: [message] });
}

function CompletionRow(
  h: Html.H<typeof Message.Type>,
  record: TaskRecognition,
  title: string | undefined,
  name: string | undefined,
  waiting: boolean,
  timeZone: string | null,
) {
  const { memberId, completedAt, partOfDay, completionVersion, recognitionVersion } = record;
  const detailsId = h.id(`completion-${completionVersion}`);

  const review =
    title !== undefined &&
    name !== undefined &&
    Button(h, {
      label: "Review",
      accessibleLabel: `Review ${title} for ${name}`,
      describedBy: detailsId,
      disabled: waiting,
      ref: ReviewButton.at(completionVersion),
      onPress: Message.ClickedReviewCompletion({ completionVersion, recognitionVersion }),
    });

  const details = Stack(h, {
    element: h.div.id(detailsId),
    gap: "xsmall",
    children: [
      CompletionDetails(
        h,
        title ?? "Unavailable task",
        name ?? unavailableMember(memberId),
        completedAt,
        partOfDay,
        timeZone,
      ),
      Text(h, { strong: true, children: [credit(record)] }),
    ],
  });

  return h.li
    .key(completionVersion)
    .class("recognition-row")
    .children(Row(h, { grow: "first", justify: "end", children: [details, review] }));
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

  const totalRows = Array.from(totals, ([id, count]) =>
    ListRow(h, {
      key: id,
      title: members.get(id) ?? unavailableMember(id),
      trailing: h.strong(stars(count)),
    }),
  );

  const totalList = List(h, { label: "Stars by member", children: totalRows });

  const rows = data.completions.map((record) =>
    CompletionRow(
      h,
      record,
      tasks.get(record.taskId),
      members.get(record.memberId),
      waiting,
      timeZone,
    ),
  );

  return Stack(h, {
    element: h.div.key("list").attr("aria-busy", waiting ? "true" : "false"),
    children: [
      totals.size === 0 ? Text(h, { children: ["No household members to show."] }) : totalList,
      h.h3
        .class("recognition-heading")
        .ref(CompletionsHeading)
        .attr("tabindex", "-1")
        .children("Completed personal tasks"),
      data.completions.length === 0
        ? Text(h, { children: ["No new personal task completions to review yet."] })
        : Stack(h, {
            element: h.ul.attr("aria-label", "Completed personal tasks"),
            children: rows,
          }),
    ],
  });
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

  const unconfirmed = !changed && phase === "unconfirmed";

  const changedAlert = Alert(h, {
    tone: "danger",
    live: true,
    message: "This review changed. Go back and review the current completion.",
  });

  const unconfirmedAlert = Alert(h, {
    tone: "danger",
    live: true,
    message: "Couldn’t confirm the change. You can retry the same request.",
  });

  const retryButton = StarButton(h, selection, {
    enabled: canSet(current, selection, phase),
    pending: false,
    retry: true,
  });

  return Stack(h, {
    element: h.div.key("selection"),
    children: [
      h.h3
        .class("recognition-heading")
        .ref(ReviewHeading)
        .attr("tabindex", "-1")
        .children(payload.starred ? "Award one star?" : "Remove this star?"),
      CompletionDetails(h, taskTitle, memberName, completedAt, payload.partOfDay, timeZone),
      current && Text(h, { strong: true, children: [credit(current)] }),
      phase === "saving"
        ? Status(h, "Saving…")
        : phase === "confirmed"
          ? Status(h, payload.starred ? "Star awarded." : "Star removed.")
          : changed
            ? changedAlert
            : unconfirmed && unconfirmedAlert,
      unconfirmed && Row(h, { children: [retryButton] }),
    ],
  });
}

export const RecognitionSettingsNoDeps = Html.component({
  name: "RecognitionSettings",
  props: Schema.Struct({ timeZone: Schema.NullOr(Schema.String) }),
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
      const step = $.evolve({ selected: null, phase: "reviewing" });

      if (current !== undefined)
        return step.run(
          HtmlCommand.focus(ReviewButton.at(current.completionVersion), () => Component.noop),
        );

      return AsyncResult.isFailure($.queries.review)
        ? step.run(HtmlCommand.focus(RefreshButton, () => Component.noop))
        : step.run(HtmlCommand.focus(CompletionsHeading, () => Component.noop));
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
    const review = h.queries.review;
    const current = selected === null ? undefined : currentCompletion(settled(review), selected);
    const busy = phase === "saving";

    const selection =
      selected !== null && SelectionDetails(h, selected, phase, review, current, h.props.timeZone);

    const failed = AsyncResult.isFailure(review);

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: "Couldn’t load completions, tasks, and members.",
    });

    const loadError = failed && h.div.key("load-error").children(loadAlert);

    const refreshButton = Button(h, {
      iconOnly: true,
      icon: refreshCw,
      variant: "quiet",
      label: "Refresh",
      ref: RefreshButton,
      onPress: Message.ClickedRefresh(),
    });

    const refresh =
      (selected === null || failed) &&
      Row(h, {
        element: h.div.key("refresh").attr("data-recognition-refresh", ""),
        justify: "end",
        grow: selected === null ? "first" : undefined,
        children: [
          selected === null && Heading(h, { level: 3, children: ["Stars by member"] }),
          refreshButton,
        ],
      });

    const status = AsyncResult.match(review, {
      onInitial: () => Status(h, "Loading completions…"),
      onFailure: () => null,
      onSuccess: ({ waiting }) =>
        selected !== null && waiting && !busy
          ? Status(h, "Checking the current completion…")
          : null,
    });

    const list =
      selected === null &&
      AsyncResult.isSuccess(review) &&
      ReviewList(h, review.value, review.waiting, h.props.timeZone);

    const description =
      selected === null &&
      Text(h, {
        element: h.p.key("description"),
        tone: "muted",
        children: ["Personal tasks completed after the household server upgrade appear here."],
      });

    const body = h.div
      .class("recognition-content")
      .onMount(FollowRefresh({ chosen: selected !== null, failed }))
      .children(Stack(h, { children: [description, selection, loadError, refresh, status, list] }));

    const starButton = (selected: Selection) => {
      const button = StarButton(h, selected, {
        enabled: phase === "reviewing" && canSet(current, selected, phase),
        pending: busy,
        retry: false,
      });

      return Stack(h, {
        element: h.div.key("star").attr("data-recognition-star", ""),
        children: [button],
      });
    };

    const backButton = Button(h, {
      label: "Back",
      disabled: busy,
      onPress: Message.ClickedBack(),
    });

    const dialog = Dialog(h, {
      open,
      title: "Household stars",
      focusTitle: true,
      onOpen: Message.RequestedOpenReview(),
      onClose: Message.RequestedCloseReview(),
      trigger: (part) => {
        const trigger = Button(h, {
          iconOnly: true,
          label: "Review stars",
          icon: chevronRight,
          variant: "quiet",
          part,
        });

        return Card(h, {
          title: "Household stars",
          headingLevel: 3,
          action: trigger,
          children: [],
        });
      },
      children: [body],
      actions: (close) =>
        selected === null
          ? [Button(h, { label: "Close", key: "close", part: close })]
          : [
              Stack(h, { element: h.div.key("back"), children: [backButton] }),
              starButton(selected),
            ],
    });

    return dialog;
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
