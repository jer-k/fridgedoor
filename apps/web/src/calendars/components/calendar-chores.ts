import { KeepPanelFocus } from "#components/keep-panel-focus";
import { reportReadOutage } from "#components/read-outage-notice";
import { Alert, type AlertOptions } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { ChoreList } from "./chore-list.ts";
import { DayAgenda } from "./day-agenda.ts";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { OpenEventEditor } from "#domain/calendars/event-draft";
import { Chips } from "#components/ui/chips";
import { scheduledChoreQuery, chorePeriod } from "#domain/calendars/chore-period";
import { CalendarDate, calendarDateLabel } from "#domain/calendars/day-range";
import { shownReadValue } from "#domain/api/read-outage";
import { RejectedZone, ZoneReview, zoneReviewBlocked } from "#domain/household/zone-review";
import { GetDeparturePreparation } from "../queries/get-departure-preparation.ts";
import { ListPreparationChoices } from "../queries/list-preparation-choices.ts";
import { GetHouseholdTimeZone } from "#household/queries/get-household-time-zone";
import { ListMembers } from "#members/queries/list-members";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ReadTaskStreaks } from "#tasks/queries/read-task-streaks";
import { Member } from "@fridgedoor/domain/members";
import { TaskCompletionTarget } from "@fridgedoor/domain/tasks";
import { Clock, Effect, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Router, Subscription, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { TasksApi } from "#api/services/api";
import { nextBoardRefresh } from "#domain/tasks/board-time";
import { GuardCompletionPress } from "#tasks/components/completion-press";
import {
  CompletionWriteError,
  taskCompletionGuard,
  TaskCompletionObservation,
  writeTaskCompletion,
} from "#tasks/components/task-completion";
import { calendarChoreRows } from "./chore-rows.ts";

const ChoreEvents = UiSchema.TaggedEnum({
  ClickedEditEvent: OpenEventEditor.fields,
  ClickedRetry: {},
  DismissedHiddenIssue: {},
  ToggledList: {},
  RequestedTime: { date: CalendarDate, minute: Schema.Natural },
  PickedChoreDate: { date: CalendarDate },
});

const Message = UiSchema.TaggedEnum({
  ClickedEditEvent: OpenEventEditor.fields,
  RetriedEvents: {},
  ToggledList: {},
  RequestedTime: { date: CalendarDate, minute: Schema.Natural },
  PickedChoreDate: { date: CalendarDate },
  ClickedChore: { identity: Schema.String },
  SettledRead: {},
  FinishedWrite: {
    label: Schema.String,
    issue: Schema.NullOr(CompletionWriteError),
    zone: RejectedZone,
  },
  RequestedRefresh: {},
  ClickedRetry: {},
  DismissedIssue: {},
});

const refresh = Command.make("calendar/RefreshChores", {}, () => ListTaskOccurrences.invalidate());

const retry = Command.make("calendar/RetryChores", {}, () =>
  Effect.all(
    [ListTaskOccurrences.invalidate(), ListMembers.invalidate(), GetHouseholdTimeZone.invalidate()],
    { discard: true },
  ),
);

const holdNavigation = Effect.serviceOption(Router.Router).pipe(
  Effect.flatMap((router) =>
    Option.isSome(router) ? router.value.block("calendar-chore") : Effect.void,
  ),
);

/** The command protects the request. Keep the panel mounted until its result reaches update. */
const protectWrite = Subscription.make(
  "calendar-chore",
  Stream.callback<never>(() => holdNavigation),
);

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
        yield* holdNavigation;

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
  today: Schema.optional(CalendarDate),
  locale: Schema.String,
  dayCount: Schema.Literals([1, 3, 7]),
  timedView: Schema.Boolean,
  gridAvailable: Schema.Boolean,
  people: Schema.optional(
    Schema.Struct({
      editorOpen: Schema.optional(Schema.Boolean),
      now: UtcDateTime,
      calendars: Schema.Array(StoredCalendar),
      requestedDate: Schema.optional(CalendarDate),
    }),
  ),
  expanded: Schema.Boolean,
  enabled: Schema.Boolean,
  member: Schema.optional(Schema.String),
  members: Schema.Array(Member),
  membersReady: Schema.Boolean,
  timeZone: Schema.String,
  zoneReview: Schema.optional(ZoneReview),
  visible: Schema.Boolean,
});

export const CalendarChoresNoDeps = Html.component({
  name: "CalendarChores",
  props: Props,
  model: Schema.Struct({
    saving: Schema.NullOr(Schema.String),
    issue: Schema.NullOr(Schema.Struct({ label: Schema.String, reason: CompletionWriteError })),
    overdueRefresh: Schema.Boolean,
    rejected: Schema.NullOr(RejectedZone),
  }),
  message: Message,
  events: ChoreEvents,
  restore: false,
  queries: {
    chores: {
      query: ListTaskOccurrences,
      onChange: (read) =>
        AsyncResult.isSuccess(read) && !read.waiting ? Message.SettledRead() : undefined,
      dropPrevious: true,
      restore: false,
      args: ({ props }) => (props.enabled ? scheduledChoreQuery(props) : undefined),
    },
  },
}).make({
  init: () => ({ saving: null, issue: null, rejected: null, overdueRefresh: false }),
  update: {
    ClickedEditEvent: ($, target) => $.emit(ChoreEvents.ClickedEditEvent(target)),
    RetriedEvents: ($) => $.emit(ChoreEvents.ClickedRetry()),
    ToggledList: ($) => $.emit(ChoreEvents.ToggledList()),
    RequestedTime: ($, { date, minute }) => $.emit(ChoreEvents.RequestedTime({ date, minute })),
    PickedChoreDate: ($, { date }) => $.emit(ChoreEvents.PickedChoreDate({ date })),
    ClickedChore: ($, { identity }) => {
      const { chores } = $.queries;

      if (
        $.model.saving !== null ||
        !$.props.enabled ||
        ($.props.timedView && !$.props.expanded) ||
        !$.props.membersReady ||
        !AsyncResult.isSuccess(chores) ||
        ($.model.overdueRefresh && chores.waiting) ||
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
          Command.map((issue) =>
            Message.FinishedWrite({
              issue,
              zone,
              label: row.title + " · " + row.detail + " · " + $.props.date,
            }),
          ),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    FinishedWrite: ($, { issue, zone, label }) =>
      $.evolve({
        saving: null,
        issue: issue === null ? null : { label, reason: issue },
        rejected: issue === "time-zone-changed" ? zone : null,
        overdueRefresh:
          issue === null &&
          $.props.enabled &&
          ($.queries.chores.waiting || AsyncResult.isFailure($.queries.chores)),
      }),
    SettledRead: ($) => ($.model.overdueRefresh ? $.evolve({ overdueRefresh: false }) : $.model),
    DismissedIssue: ($) =>
      $.props.enabled
        ? $.evolve({ issue: null })
        : $.evolve({ issue: null }).emit(ChoreEvents.DismissedHiddenIssue()),
    ClickedRetry: ($) => $.run(retry.make().pipe(Command.asNoop)),
    RequestedRefresh: ($) => $.run(refresh.make().pipe(Command.asNoop)),
  },
  subscriptions: ({ props, model, queries: { chores } }) => {
    const hold = model.saving === null ? [] : [protectWrite];

    if (!props.enabled || !props.visible || !AsyncResult.isSuccess(chores)) return hold;
    const deadline = nextBoardRefresh(chores.timestamp, props.timeZone, chores.value);

    return [
      ...hold,
      Subscription.make("calendar-deadline", [deadline] as const, ([at]) =>
        Stream.fromEffect(
          Effect.gen(function* () {
            let now = yield* Clock.currentTimeMillis;

            while (at > now) {
              yield* Effect.sleep(at - now);
              now = yield* Clock.currentTimeMillis;
            }

            return Message.RequestedRefresh();
          }),
        ),
      ),
    ];
  },
  view: (h, model) => {
    const zoneBlocked = zoneReviewBlocked(model.rejected, h.props);

    const { people } = h.props;

    const warning = (key: string, options: AlertOptions<typeof Message.Type, never>) =>
      people === undefined
        ? [Alert(h, options)]
        : [
            h.div
              .key(key)
              .class("calendar-people-warning")
              .children(
                Alert(h, { ...options, action: undefined }),
                options.action && h.div.children(options.action),
              ),
          ];

    const issue = warning("dismiss-issue", {
      tone: "warning",
      live: true,
      message:
        model.issue === null ? undefined : model.issue.label + ". " + messages[model.issue.reason],
      action:
        model.issue === null || (zoneBlocked && h.props.enabled)
          ? undefined
          : Button(h, {
              label: "Dismiss",
              variant: "secondary",
              onPress: Message.DismissedIssue(),
            }),
    });

    if (!h.props.enabled && people === undefined)
      return h.div.attr("hidden", model.issue === null ? "" : undefined).children(issue);

    const { chores } = h.queries;
    const shown = h.props.enabled ? shownReadValue(chores) : undefined;
    const rows = calendarChoreRows(shown ?? [], h.props);
    const { timedView, dayCount, date, locale } = h.props;
    const folded = timedView && !h.props.expanded;
    const canJump = timedView && h.props.gridAvailable;
    const failed = AsyncResult.isFailure(chores) || !h.props.membersReady;
    const blocked = failed || zoneBlocked || model.overdueRefresh;

    const controls =
      blocked || folded ? [] : rows.filter((row) => row.action !== undefined).map((row) => row.key);

    if (canJump && !folded) {
      for (const row of rows) {
        if (row.minute !== undefined) controls.push("jump:" + row.key);
      }
    }

    if (people !== undefined) controls.push("people");

    if (failed || zoneBlocked) controls.push("retry");

    if (model.issue !== null) controls.push("dismiss");

    const items = rows.map((row) => ({
      key: row.key,
      title: row.title,
      ownerId: row.ownerId,
      identity: row.identity,
      checked: row.checked,
      carried: row.carried,
      minute: row.minute,
      detail: model.saving === row.key ? row.detail + " · Saving…" : row.detail,
      disabled:
        blocked || row.action === undefined || (model.saving !== null && model.saving !== row.key),
    }));

    const list = (carried: boolean) =>
      ChoreList(
        h,
        items,
        carried,
        Message.ClickedChore,
        canJump ? (minute) => Message.RequestedTime({ date, minute }) : undefined,
      );

    const paused =
      failed || zoneBlocked
        ? warning("retry-chores", {
            tone: "warning",
            message: zoneBlocked
              ? "Refresh the household time zone before changing chores."
              : shown === undefined
                ? "Couldn’t load chores."
                : "Showing saved chores. Changes are paused.",
            action: Button(h, {
              label: "Retry chores",
              variant: "secondary",
              pending: chores.waiting,
              onPress: Message.ClickedRetry(),
            }),
          })
        : [];

    const children: View.Children<typeof Message.Type, never> = [
      ...(people === undefined ? issue : paused),
      model.overdueRefresh &&
        h.p.attr("role", "status").children("Chore saved. The list hasn’t refreshed yet."),
      ...(people === undefined ? paused : issue),
      !folded &&
        canJump &&
        rows.some((r) => r.minute !== undefined) &&
        h.span
          .class("calendar-chore-key")
          .children("Dots mark scheduled times. Choose a timed chore to jump to its dot."),
      !folded &&
        dayCount > 1 &&
        Chips(h, {
          label: "Chore date",
          key: "chore-date",
          value: date,
          options: chorePeriod(date, dayCount).dates.map((day) => ({
            value: day,
            label: Temporal.PlainDate.from(day).toLocaleString(locale, {
              weekday: "short",
              day: "numeric",
            }),
            accessibleLabel: calendarDateLabel(day, locale),
          })),
          onSelect: (day) => Message.PickedChoreDate({ date: day }),
        }),
      !failed && shown === undefined && h.span.attr("role", "status").children("Loading chores…"),
      !folded &&
        shown !== undefined &&
        rows.length === 0 &&
        h.span.children("No chores scheduled."),
      !people && !folded && rows.some((row) => !row.carried) && list(false),
      !people && !folded && rows.some((row) => row.carried) && h.h3.children("Carried forward"),
      !people && !folded && rows.some((row) => row.carried) && list(true),
    ];

    const frame = h.div.onMount(GuardCompletionPress({}));
    const outage = h.props.enabled && reportReadOutage(h, [chores], true);

    const panel = h.div.onMount(
      KeepPanelFocus({
        controls,
        ...(folded && { fallbackId: "calendar-show-list" }),
      }),
    );

    if (people !== undefined) {
      const schedule = DayAgenda(h, {
        key: JSON.stringify(["people", people.requestedDate, h.props.member]),
        props: {
          view: "people",
          date,
          timeZone: h.props.timeZone,
          locale,
          zoneReview: h.props.zoneReview,
          members: h.props.members,
          member: h.props.member,
          calendars: people.calendars,
          now: people.now,
          editorOpen: people.editorOpen,
          chores: shown === undefined ? undefined : items,
        },
        onEmit: {
          ClickedEditEvent: Message.ClickedEditEvent,
          ClickedRetry: () => Message.RetriedEvents(),
          ClickedChore: Message.ClickedChore,
        },
      });

      return frame.children(
        outage,
        panel
          .class("calendar-people-panel")
          .attrs({ tabindex: "-1", role: "group", "aria-label": "People schedule" })
          .children(h.props.enabled ? children : issue, schedule),
      );
    }

    if (folded && !failed && !zoneBlocked && model.issue === null && !model.overdueRefresh)
      return frame.attr("hidden", "").children(outage, panel);

    const card = Card(h, {
      title: "Chores",
      children,
      action:
        timedView && !folded
          ? Button(h, {
              key: "fold",
              label: "Hide list",
              variant: "secondary",
              onPress: Message.ToggledList(),
            })
          : undefined,
    });

    return frame.children(
      outage,
      panel
        .attrs({
          role: "group",
          "aria-label": "Calendar chores",
          tabindex: "-1",
          id: "calendar-chores-panel",
        })
        .children(card),
    );
  },
});
