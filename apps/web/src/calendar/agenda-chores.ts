import { KeepPanelFocus } from "#components/keep-panel-focus";
import { reportReadOutage } from "#components/read-outage-notice";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { List, ListRow } from "#components/ui/list-row";
import { calendarDayRange, CalendarDate } from "#domain/day-range";
import { shownReadValue } from "#domain/read-outage";
import { RejectedZone, ZoneReview, zoneReviewBlocked } from "#domain/zone-review";
import { GetDeparturePreparation, ListPreparationChoices } from "#queries/departure-preparation";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { ListMembers } from "#queries/list-members";
import { GetTaskRoutine, ListTaskOccurrences, ReadTaskStreaks } from "#queries/task-board";
import { Member } from "@fridgedoor/domain/members";
import { TaskCompletionTarget } from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, Subscription, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { TasksApi } from "../services/api.ts";
import { nextBoardRefresh } from "../tasks/board-time.ts";
import { GuardCompletionPress } from "../tasks/completion-press.ts";
import {
  CompletionWriteError,
  taskCompletionGuard,
  TaskCompletionObservation,
  writeTaskCompletion,
} from "../tasks/task-completion.ts";
import { calendarChoreRows } from "./chore-rows.ts";

const Message = UiSchema.TaggedEnum({
  ClickedChore: { identity: Schema.String },
  FinishedWrite: { issue: Schema.NullOr(CompletionWriteError), zone: RejectedZone },
  RequestedRefresh: {},
  DismissedIssue: {},
});

const refresh = Command.make("calendar/RefreshChores", {}, () => ListTaskOccurrences.invalidate());

export class WriteCalendarChore extends Command.Service<WriteCalendarChore>()(
  "calendar/WriteChore",
  {
    args: {
      target: TaskCompletionTarget,
      status: Schema.Literals(["done", "undo"]),
      timeZone: Schema.String,
      observed: TaskCompletionObservation,
    },
    success: Schema.NullOr(CompletionWriteError),
    invalidates: () => [
      ListTaskOccurrences,
      ListMembers,
      GetTaskRoutine,
      ReadTaskStreaks,
      GetDeparturePreparation,
      ListPreparationChoices,
      GetHouseholdTimeZone,
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(TasksApi, (api) =>
      Effect.fnUntraced(function* ({ observed, ...args }) {
        const router = yield* Effect.serviceOption(Router.Router);

        if (Option.isSome(router)) yield* router.value.block("calendar-chore");

        return yield* writeTaskCompletion(api, {
          ...args,
          guard: taskCompletionGuard(observed),
        }).pipe(
          Effect.timeout("10 seconds"),
          Effect.match({
            onSuccess: () => null,
            onFailure: (error) =>
              Schema.is(CompletionWriteError)(error) ? error : ("unavailable" as const),
          }),
        );
      }),
    ),
  );
}

const messages = {
  conflict: "This chore changed. Check the updated list before trying again.",
  "time-zone-changed": "The household time zone changed. Check the date and chores again.",
  unavailable: "Couldn’t confirm the change. Check the saved status before trying again.",
};

const Props = Schema.Struct({
  date: CalendarDate,
  enabled: Schema.Boolean,
  member: Schema.optional(Schema.String),
  members: Schema.Array(Member),
  membersReady: Schema.Boolean,
  timeZone: Schema.String,
  zoneReview: Schema.optional(ZoneReview),
  visible: Schema.Boolean,
});

export const AgendaChoresNoDeps = Html.component({
  name: "AgendaChores",
  props: Props,
  model: Schema.Struct({
    saving: Schema.NullOr(Schema.String),
    issue: Schema.NullOr(CompletionWriteError),
    rejected: Schema.NullOr(RejectedZone),
  }),
  message: Message,
  restore: false,
  queries: {
    chores: {
      query: ListTaskOccurrences,
      dropPrevious: true,
      restore: false,
      args: ({ props: { date, timeZone, member, zoneReview, enabled } }) =>
        !enabled
          ? undefined
          : {
              ...calendarDayRange(Temporal.PlainDate.from(date), timeZone).query,
              projection: "calendar" as const,
              zoneVersion: zoneReview?.version,
              ...(member !== undefined && { members: [member] }),
            },
    },
  },
}).make({
  init: () => ({ saving: null, issue: null, rejected: null }),
  update: {
    ClickedChore: ($, { identity }) => {
      const { chores } = $.queries;

      if (
        $.model.saving !== null ||
        !$.props.enabled ||
        !$.props.membersReady ||
        !AsyncResult.isSuccess(chores) ||
        zoneReviewBlocked($.model.rejected, $.props)
      )
        return $.model;

      const row = calendarChoreRows(chores.value, $.props).find(
        (item) => item.identity === identity,
      );

      if (row?.action === undefined) return $.model;

      const zone = { timeZone: $.props.timeZone, version: $.props.zoneReview?.version };

      return $.evolve({ saving: row.key, issue: null, rejected: null }).run(
        WriteCalendarChore.make(row.action).pipe(
          Command.map((issue) => Message.FinishedWrite({ issue, zone })),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    FinishedWrite: ($, { issue, zone }) =>
      $.evolve({ saving: null, issue, rejected: issue === "time-zone-changed" ? zone : null }),
    DismissedIssue: ($) => $.evolve({ issue: null }),
    RequestedRefresh: ($) => $.run(refresh.make().pipe(Command.asNoop)),
  },
  subscriptions: ({ props, queries: { chores } }) => {
    if (!props.enabled || !props.visible || !AsyncResult.isSuccess(chores)) return [];
    const deadline = nextBoardRefresh(chores.timestamp, props.timeZone, chores.value);

    return [
      Subscription.make("calendar-deadline", [deadline] as const, ([at]) =>
        Stream.fromEffect(
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;

            if (at > now) yield* Effect.sleep(at - now);

            return Message.RequestedRefresh();
          }),
        ),
      ),
    ];
  },
  view: (h, model) => {
    const issue = Alert(h, {
      tone: "warning",
      live: true,
      message: model.issue === null ? undefined : messages[model.issue],
      action:
        model.issue === null
          ? undefined
          : Button(h, {
              label: "Dismiss",
              variant: "secondary",
              onPress: Message.DismissedIssue(),
            }),
    });

    if (!h.props.enabled)
      return h.div.attr("hidden", model.issue === null ? "" : undefined).children(issue);

    const { chores } = h.queries;
    const shown = shownReadValue(chores);
    const rows = calendarChoreRows(shown ?? [], h.props);
    const failed = AsyncResult.isFailure(chores);
    const blocked = failed || !h.props.membersReady || zoneReviewBlocked(model.rejected, h.props);

    const controls = blocked
      ? []
      : rows.filter((row) => row.action !== undefined).map((row) => row.key);

    if (failed) controls.push("retry");

    if (model.issue !== null) controls.push("dismiss");

    const list = (carried: boolean): View.Element<typeof Message.Type> =>
      List(h, {
        label: carried ? "Carried forward" : "Scheduled chores",
        children: rows
          .filter((row) => row.carried === carried)
          .map((row) =>
            ListRow(h, {
              key: row.key,
              title: row.title,
              detail: model.saving === row.key ? row.detail + " · Saving…" : row.detail,
              leading: h.span.attr("data-completion-action", row.identity).children(
                Checkbox(h, {
                  key: row.key,
                  checked: row.checked,
                  disabled:
                    blocked ||
                    row.action === undefined ||
                    (model.saving !== null && model.saving !== row.key),
                  label: row.title + " · " + row.detail,
                  onToggle: () => Message.ClickedChore({ identity: row.identity }),
                }),
              ),
            }),
          ),
      });

    const children: View.Children<typeof Message.Type, never> = [
      issue,
      failed &&
        Alert(h, {
          tone: "warning",
          message:
            shown === undefined
              ? "Couldn’t load chores."
              : "Showing saved chores. Changes are paused.",
          action: Button(h, {
            label: "Retry chores",
            variant: "secondary",
            pending: chores.waiting,
            onPress: Message.RequestedRefresh(),
          }),
        }),
      !failed && shown === undefined && h.span.attr("role", "status").children("Loading chores…"),
      shown !== undefined && rows.length === 0 && h.span.children("No chores scheduled."),
      rows.some((row) => !row.carried) && list(false),
      rows.some((row) => row.carried) && h.h3.children("Carried forward"),
      rows.some((row) => row.carried) && list(true),
    ];

    const card = Card(h, { title: "Chores", children });

    return h.div
      .onMount(GuardCompletionPress({}))
      .children(
        reportReadOutage(h, [chores], true),
        h.div
          .attrs({ role: "group", "aria-label": "Calendar chores", tabindex: "-1" })
          .onMount(KeepPanelFocus({ controls }))
          .children(card),
      );
  },
});

export const AgendaChores = AgendaChoresNoDeps.pipe(
  Component.provide(
    Layer.merge(ListTaskOccurrences.layer, WriteCalendarChore.layer).pipe(
      Layer.provide(TasksApi.layer),
    ),
  ),
);
