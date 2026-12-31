import { presentRead, shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#api/queries/retry-failed-read";
import { ZoneReview, RejectedZone, zoneReviewBlocked } from "#domain/household/zone-review";
import { GetHouseholdTimeZone } from "#household/queries/get-household-time-zone";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Avatar } from "#components/ui/avatar";
import { Button } from "#components/ui/button";
import { Heading } from "#components/ui/heading";
import { HiddenText } from "#components/ui/hidden-text";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { List, ListRow } from "#components/ui/list-row";
import { Progress } from "#components/ui/progress";
import { ListMembers } from "#members/queries/list-members";
import { GetTaskRoutine } from "../queries/get-task-routine.ts";
import { ListTaskOccurrences } from "../queries/list-task-occurrences.ts";
import { ReadTaskStreaks } from "../queries/read-task-streaks.ts";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import {
  TaskCompletionGuard,
  TaskRoutineQuery,
  TaskSlot,
  type VersionedTaskRoutine as RoutineData,
  type VersionedTaskRoutineStep as RoutineStep,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Router, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { RefreshHouseholdTimeZone } from "#household/components/household-time-zone-scope";
import {
  RefreshRewardsProgress,
  RewardsProgressNoDeps,
  rewardsProgressLayer,
} from "#rewards/components/rewards-progress";
import { MembersApi, TasksApi } from "#api/services/api";
import { localDay, taskClock } from "#domain/tasks/board-time";
import { taskCompletionGuard, writeTaskCompletion } from "./task-completion.ts";
import { TaskStreakAudience, TaskStreaksNoDeps, taskStreaksLayer } from "./task-streaks.ts";
import "./task-routine.css";

const Scope = Schema.Struct({
  memberId: Id,
  day: TaskRoutineQuery.fields.day,
});

const WriteScope = Schema.Struct({
  ...Scope.fields,
  timeZone: TaskRoutineQuery.fields.timeZone,
});

const StepAction = Schema.Struct({
  ...WriteScope.fields,
  occurrenceId: Id,
  status: Schema.Literals(["done", "undo"]),
  finishedAt: TaskSlot.fields.at,
  observed: Schema.Struct({
    taskVersion: TaskCompletionGuard.fields.taskVersion,
    slotVersion: TaskCompletionGuard.fields.slotVersion,
    actorVersion: Member.fields.version,
  }),
});

const PendingWrite = Schema.Struct({ ...WriteScope.fields, occurrenceId: Id });

const WriteIssue = Schema.Literals(["changed", "unavailable"]);

const ScopedIssue = Schema.Struct({ ...Scope.fields, issue: WriteIssue });

export const TaskRoutineMessage = UiSchema.TaggedEnum({
  PickedMember: { memberId: Id },
  ClickedChangeMember: {},
  LoadedMembers: { ids: Schema.Array(Id) },
  ClickedStepAction: StepAction.fields,
  FinishedWrite: { ...WriteScope.fields, issue: Schema.NullOr(WriteIssue) },
  RejectedWriteTimeZone: { ...WriteScope.fields, version: Schema.optional(Schema.Natural) },
  DismissedTimeZoneError: {},
  RequestedTimeZoneRefresh: {},
  RequestedRefresh: {},
  ClickedRetryRead: {},
  FinishedRetryRead: {},
  IgnoredRepeat: {},
  SettledRoutine: {},
});

export const TaskRoutineEvents = UiSchema.TaggedEnum({
  ChangedPending: { pending: Schema.Boolean, saved: Schema.Boolean },
  SupersededTabRequest: {},
});

const PickerHeading = Html.ref("RoutinePickerHeading", "h3");

const ChangePersonButton = Html.ref("RoutineChangePersonButton", "button");

/**
 * Focuses the person picker after a change that waited for a save, unless the
 * person has since moved to something outside the routine.
 */
export const TakeFocusFromRoutine = Mount.make(
  "TakeFocusFromRoutine",
  {},
  (heading: HTMLHeadingElement) =>
    Effect.sync(() => {
      const { activeElement, body } = heading.ownerDocument;

      if (activeElement === body || heading.closest(".routine-panel")?.contains(activeElement))
        heading.focus();

      return Component.noop;
    }),
);

const finished = ({ slot }: RoutineStep) => slot.status === "done" || slot.status === "skipped";

function targetStep(routine: RoutineData, action: typeof StepAction.Type) {
  if (
    routine.day !== action.day ||
    routine.memberId !== action.memberId ||
    routine.timeZone !== action.timeZone
  )
    return undefined;

  const step =
    action.status === "done"
      ? routine.current
      : routine.steps.find((step) => finished(step) && step.occurrence.id === action.occurrenceId);

  return step?.occurrence.id === action.occurrenceId &&
    step.slot.memberId === action.memberId &&
    step.slot.at === action.finishedAt &&
    step.occurrence.taskVersion === action.observed.taskVersion &&
    step.slot.slotVersion === action.observed.slotVersion
    ? step
    : undefined;
}

const currentResult = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

const routineQueries = [ListMembers, GetTaskRoutine, ReadTaskStreaks];

const sameWriteScope = Schema.toEquivalence(WriteScope);

/** Acquire before the preflight read. The pending subscription keeps the block through refetch. */
const holdNavigation = Effect.serviceOption(Router.Router).pipe(
  Effect.flatMap((router) =>
    Option.isSome(router) ? router.value.block("task-routine-write") : Effect.void,
  ),
);

const protectRoutineWrite = Subscription.make(
  "task-routine-write",
  Stream.callback<never>(() => holdNavigation),
);

export class RefreshRoutine extends Command.Service<RefreshRoutine>()("tasks/RefreshRoutine", {
  invalidates: () => routineQueries,
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class WriteRoutineStep extends Command.Service<WriteRoutineStep>()(
  "tasks/WriteRoutineStep",
  {
    args: StepAction.fields,
    success: TaskRoutineMessage,
    error: Schema.Literal("time-zone-changed"),
    invalidates: () => [...routineQueries, ListTaskOccurrences, GetHouseholdTimeZone],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(TasksApi, (api) =>
      Effect.fnUntraced(function* (action) {
        yield* holdNavigation;
        const { memberId, day, timeZone, status, observed } = action;

        const write = Effect.gen(function* () {
          const today = yield* Clock.currentTimeMillis;

          if (localDay(today, timeZone) !== day) return yield* Effect.fail("changed" as const);

          const routine = yield* api.tasks
            .routine({ query: { memberId, day, timeZone } })
            .pipe(Effect.catchTag("NotFound", () => Effect.fail("changed" as const)));

          const step = targetStep(routine, action);
          const now = yield* Clock.currentTimeMillis;

          if (step === undefined || localDay(now, timeZone) !== day)
            return yield* Effect.fail("changed" as const);

          const { taskId, occurrenceKey, partOfDay } = step.occurrence;

          yield* writeTaskCompletion(api, {
            status,
            target: { taskId, occurrenceKey, partOfDay, memberId },
            timeZone,
            expectedPersonalSlot: memberId,
            guard: taskCompletionGuard(observed),
          });
        });

        const [issue] = yield* Effect.all(
          [
            write.pipe(
              Effect.timeout("10 seconds"),
              Effect.match({
                onSuccess: () => null,
                onFailure: (error) =>
                  error === "changed" || error === "conflict"
                    ? ("changed" as const)
                    : error === "time-zone-changed"
                      ? error
                      : ("unavailable" as const),
              }),
            ),
            Effect.sleep("650 millis"),
          ],
          { concurrency: 2 },
        );

        if (issue === "time-zone-changed") return yield* Effect.fail(issue);

        return TaskRoutineMessage.FinishedWrite({ memberId, day, timeZone, issue });
      }),
    ),
  );
}

const partNames = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
} as const;

const Routine = Html.component({
  name: "TaskRoutine",
  props: Schema.Struct({
    now: Schema.NullOr(Schema.Finite),
    zoneReview: Schema.optional(ZoneReview),
    timeZone: TaskRoutineQuery.fields.timeZone,
    density: Schema.optional(Schema.Literal("wall")),
    opening: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    memberId: Schema.NullOr(Id),
    pending: Schema.NullOr(PendingWrite),
    retrying: Schema.Boolean,
    changing: Schema.Boolean,
    takeFocus: Schema.Boolean,
    settled: Schema.NullOr(Id),
    error: Schema.NullOr(ScopedIssue),
    rejectedTimeZone: Schema.NullOr(RejectedZone),
  }),
  message: TaskRoutineMessage,
  events: TaskRoutineEvents,
  restore: false,
  queries: {
    members: {
      query: ListMembers,
      args: () => ({}),
      onChange: (result) => {
        const members = currentResult(result);

        return members === undefined
          ? undefined
          : TaskRoutineMessage.LoadedMembers({ ids: members.map(({ id }) => id) });
      },
    },
    routine: {
      query: GetTaskRoutine,
      dropPrevious: true,
      args: ({ model, props }) => {
        if (model.memberId === null || props.now === null) return undefined;

        const { timeZone, now } = props;

        return {
          day: localDay(now, timeZone),
          timeZone,
          memberId: model.memberId,
          zoneVersion: props.zoneReview?.version,
        };
      },
      onChange: (result) =>
        AsyncResult.isInitial(result) ? undefined : TaskRoutineMessage.SettledRoutine(),
    },
  },
});

export const TaskRoutineNoDeps = Routine.make({
  init: ($) =>
    $.set({
      memberId: null,
      pending: null,
      retrying: false,
      changing: false,
      takeFocus: false,
      settled: null,
      error: null,
      rejectedTimeZone: null,
    }).run(RefreshRoutine.make()),
  update: {
    PickedMember: ($, { memberId }) =>
      $.model.memberId !== null ||
      $.model.pending ||
      !shownReadValue($.queries.members)?.some(({ id }) => id === memberId)
        ? $.model
        : $.evolve({ memberId, takeFocus: false, error: null }).run(
            HtmlCommand.focus(ChangePersonButton, () => Component.noop),
          ),
    ClickedChangeMember: ($) => {
      if ($.model.pending === null)
        return $.evolve({
          memberId: null,
          takeFocus: false,
          settled: null,
          error: null,
          rejectedTimeZone: null,
        }).run(HtmlCommand.focus(PickerHeading, () => Component.noop));

      return $.evolve({ changing: true }).emit(TaskRoutineEvents.SupersededTabRequest());
    },
    LoadedMembers: ($, { ids }) =>
      $.model.memberId === null || ids.includes($.model.memberId)
        ? $.model
        : $.evolve({
            memberId: null,
            changing: false,
            takeFocus: false,
            settled: null,
            error: null,
            rejectedTimeZone: null,
          }).emit(TaskRoutineEvents.SupersededTabRequest()),
    ClickedStepAction: ($, { _tag, ...action }) => {
      const { now, timeZone } = $.props;
      const { memberId, pending, rejectedTimeZone } = $.model;

      if (
        pending !== null ||
        action.timeZone !== timeZone ||
        zoneReviewBlocked(rejectedTimeZone, $.props) ||
        now === null ||
        memberId !== action.memberId ||
        localDay(now, timeZone) !== action.day
      )
        return $.model;

      const member = currentResult($.queries.members)?.find(({ id }) => id === memberId);
      const routine = currentResult($.queries.routine);

      if (
        member?.version !== action.observed.actorVersion ||
        routine === undefined ||
        targetStep(routine, action) === undefined
      )
        return $.model;

      const version = $.props.zoneReview?.version;
      const scope = { day: action.day, memberId: action.memberId, timeZone };

      return $.evolve({
        pending: { ...scope, occurrenceId: action.occurrenceId },
        error: null,
        rejectedTimeZone: null,
      })
        .emit(TaskRoutineEvents.ChangedPending({ pending: true, saved: false }))
        .run(
          WriteRoutineStep.make(action).pipe(
            Command.match({
              onSuccess: (message) => message,
              onFailure: () => TaskRoutineMessage.RejectedWriteTimeZone({ ...scope, version }),
            }),
            Command.afterRefetch("5 seconds"),
          ),
        );
    },
    FinishedWrite: ($, message) => {
      if ($.model.pending === null || !sameWriteScope($.model.pending, message)) return $.model;

      const { memberId, day, issue } = message;
      const { now, timeZone } = $.props;

      const sameRoutine =
        $.model.memberId === memberId &&
        timeZone === message.timeZone &&
        now !== null &&
        localDay(now, timeZone) === day;

      const changed = $.model.changing && issue === null;

      return $.evolve({
        pending: null,
        changing: false,
        error: sameRoutine && issue !== null ? { memberId, day, issue } : null,
        ...(changed && { memberId: null, takeFocus: true, settled: null, rejectedTimeZone: null }),
      })
        .emit(TaskRoutineEvents.ChangedPending({ pending: false, saved: issue === null }))
        .run(RefreshRewardsProgress.make());
    },
    RejectedWriteTimeZone: ($, message) =>
      $.model.pending === null || !sameWriteScope($.model.pending, message)
        ? $.model
        : $.evolve({
            pending: null,
            changing: false,
            rejectedTimeZone:
              message.memberId === $.model.memberId
                ? { timeZone: message.timeZone, version: message.version }
                : null,
          })
            .emit(TaskRoutineEvents.ChangedPending({ pending: false, saved: false }))
            .run(
              RefreshHouseholdTimeZone.make().pipe(Command.asNoop),
              RefreshRoutine.make(),
              RefreshRewardsProgress.make(),
            ),
    DismissedTimeZoneError: ($) =>
      zoneReviewBlocked($.model.rejectedTimeZone, $.props) ||
      currentResult($.queries.routine) === undefined
        ? $.model
        : $.evolve({ rejectedTimeZone: null }),
    RequestedTimeZoneRefresh: ($) =>
      $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop), RefreshRoutine.make()),
    ClickedRetryRead: ($) =>
      $.model.retrying
        ? $.model
        : $.evolve({ retrying: true }).run(
            RefreshRoutine.make().pipe(
              Command.as(TaskRoutineMessage.FinishedRetryRead()),
              Command.afterRefetch("30 seconds"),
            ),
          ),
    FinishedRetryRead: ($) => $.evolve({ retrying: false }),
    RequestedRefresh: ($) => $.run(RefreshRoutine.make()),
    IgnoredRepeat: ($) => $.model,
    SettledRoutine: ($) =>
      presentRead($.queries.routine).state === "loading"
        ? $.model
        : $.evolve({ settled: $.model.memberId }),
  },
  subscriptions: ({ model }) => [
    model.pending !== null && protectRoutineWrite,
    HtmlSubscription.onVisibility((visible) =>
      visible ? TaskRoutineMessage.RequestedRefresh() : undefined,
    ),
    HtmlSubscription.onWindow("focus", TaskRoutineMessage.RequestedRefresh()),
  ],
  view: (h, model) => {
    const { members, routine } = h.queries;
    const { now, timeZone, density } = h.props;
    const memberList = shownReadValue(members) ?? [];
    const selected = memberList.find(({ id }) => id === model.memberId);
    const day = now === null ? undefined : localDay(now, timeZone);

    const results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>> =
      selected === undefined ? [members] : [members, routine];

    const loading = results.some((result) => AsyncResult.isInitial(result));
    const unavailable = results.some((result) => presentRead(result).state === "error");
    const busy = model.pending !== null || results.some(readWaiting);

    const timeZoneBlocked =
      zoneReviewBlocked(model.rejectedTimeZone, h.props) || currentResult(routine) === undefined;

    const stepBlocked = busy || timeZoneBlocked || currentResult(members) === undefined;

    const cardsHidden =
      selected !== undefined &&
      model.settled !== selected.id &&
      presentRead(routine).state === "loading";

    const data = shownReadValue(routine);
    const current = data?.current ?? null;
    const next = data?.next ?? null;
    const finishedSteps = data?.steps.filter(finished) ?? [];
    const { finished: finishedCount, total } = data?.progress ?? { finished: 0, total: 0 };
    const headingId = h.id("routine-heading");

    const controls = [
      ...(model.rejectedTimeZone === null ? [] : ["zone"]),
      ...(unavailable ? ["retry"] : []),
      ...(selected === undefined
        ? memberList.map(({ id }) => `person:${id}`)
        : [`change:${selected.id}`]),
      ...(current === null ? [] : [`done:${current.occurrence.id}`]),
      ...finishedSteps.map(({ occurrence }) => `undo:${occurrence.id}`),
    ];

    const issue =
      model.error?.day === day && model.error?.memberId === selected?.id
        ? model.error?.issue
        : undefined;

    const stepTime = (occurrence: RoutineStep["occurrence"]) => {
      const clock = taskClock(occurrence, timeZone);
      const { partOfDay } = occurrence;

      if (partOfDay === null) return clock ?? "Anytime";
      const part = partNames[partOfDay];

      return clock === null ? part : `${part} · ${clock}`;
    };

    const ignoreHeldKeys = ({ key, repeat }: { readonly key: string; readonly repeat: boolean }) =>
      repeat && (key === "Enter" || key === " ") ? TaskRoutineMessage.IgnoredRepeat() : undefined;

    const stepButton = (
      { occurrence, slot }: RoutineStep,
      status: (typeof StepAction.Type)["status"],
    ) => {
      const saving = model.pending?.occurrenceId === occurrence.id;
      const disabled = stepBlocked && !saving;

      const onPress =
        !stepBlocked && selected !== undefined && day !== undefined
          ? TaskRoutineMessage.ClickedStepAction({
              day,
              timeZone,
              memberId: selected.id,
              occurrenceId: occurrence.id,
              status,
              finishedAt: slot.at,
              observed: {
                taskVersion: occurrence.taskVersion,
                slotVersion: slot.slotVersion,
                actorVersion: selected.version,
              },
            })
          : undefined;

      const button =
        status === "done"
          ? Button(h, {
              label: "Mark done",
              accessibleLabel: `Mark done: ${occurrence.title}`,
              variant: "primary",
              disabled,
              pending: saving,
              onPress,
            })
          : Button(h, {
              label: "Undo",
              accessibleLabel: `Undo ${occurrence.title} (${stepTime(occurrence)})`,
              disabled,
              pending: saving,
              onPress,
            });

      const wrapper = h.div
        .on("keydown", ignoreHeldKeys, { preventDefault: true })
        .attr(
          "data-completion-action",
          JSON.stringify([
            day,
            timeZone,
            selected?.id,
            selected?.version,
            occurrence.id,
            occurrence.taskVersion,
            slot.slotVersion,
            status,
            stepBlocked,
          ]),
        );

      return Stack(h, { element: wrapper, children: [button] });
    };

    const pickerHeading = () => {
      const heading = h.h3.ref(PickerHeading).attr("tabindex", "-1");

      return Text(h, {
        strong: true,
        element: model.takeFocus
          ? heading.onMount(TakeFocusFromRoutine().pipe(Mount.map(() => Component.noop)))
          : heading,
        children: ["Whose routine?"],
      });
    };

    const waiting = () => {
      if (h.props.opening !== undefined)
        return `Opening ${h.props.opening} once your step is saved.`;

      return model.changing ? "Changing person once your step is saved." : "Saving your step…";
    };

    const personPicker = () =>
      memberList.length === 0
        ? Text(h, { children: ["Add a household member in Settings to start a routine."] })
        : Stack(h, {
            gap: "small",
            children: [
              pickerHeading(),
              h.div.class("routine-picker").children(
                List(h, {
                  children: memberList.map((member) =>
                    ListRow(h, {
                      key: member.id,
                      title: member.name,
                      leading: Avatar(h, {
                        name: member.name,
                        color: member.colour,
                        decorative: true,
                      }),
                      onPress: TaskRoutineMessage.PickedMember({ memberId: member.id }),
                    }),
                  ),
                }),
              ),
            ],
          });

    const progressText = `${finishedCount} of ${total} finished`;

    const renderRoutine = () =>
      Stack(h, {
        children: [
          total === 0
            ? Text(h, {
                element: h.p.attr("role", "status"),
                children: ["You have no personal steps today."],
              })
            : h.div.class("routine-progress").children(
                HiddenText(h, { element: h.p.attr("role", "status"), children: [progressText] }),
                Progress(h, {
                  key: "routine-progress",
                  label: "Routine progress",
                  labelHidden: true,
                  value: finishedCount,
                  max: total,
                  valueText: progressText,
                }),
              ),
          current === null
            ? total > 0 && finishedCount === total
              ? h.h3.class("routine-all-done").children("You finished today’s routine!")
              : null
            : h.section.class("routine-current").children(
                Stack(h, {
                  gap: "small",
                  children: [
                    Text(h, {
                      size: "caption",
                      tone: "muted",
                      strong: true,
                      children: [`Do now · ${stepTime(current.occurrence)}`],
                    }),
                    h.h3
                      .class("routine-step-title")
                      .children(
                        current.occurrence.icon === undefined
                          ? null
                          : h.span
                              .attr("aria-hidden", "true")
                              .children(`${current.occurrence.icon} `),
                        current.occurrence.title,
                      ),
                    current.occurrence.notes
                      ? h.div
                          .class("routine-notes")
                          .children(Text(h, { children: [current.occurrence.notes] }))
                      : null,
                    stepButton(current, "done"),
                  ],
                }),
              ),
          next === null
            ? null
            : h.div.class("routine-next").children(
                Text(h, {
                  size: "caption",
                  tone: "muted",
                  strong: true,
                  children: [`Up next · ${stepTime(next.occurrence)}`],
                }),
                Text(h, { children: [next.occurrence.title] }),
              ),
          finishedSteps.length === 0
            ? null
            : Stack(h, {
                gap: "small",
                children: [
                  Heading(h, { level: 3, size: "subtitle", children: ["Finished steps"] }),
                  List(h, {
                    label: "Finished steps",
                    children: finishedSteps.map((step) =>
                      ListRow(h, {
                        key: step.occurrence.id,
                        title: step.occurrence.title,
                        detail: `${stepTime(step.occurrence)} · ${step.slot.status === "skipped" ? "Skipped" : "Done"}`,
                        trailing: stepButton(step, "undo"),
                      }),
                    ),
                  }),
                ],
              }),
        ],
      });

    const problem =
      model.rejectedTimeZone !== null
        ? "The household time zone changed. Review your refreshed routine before trying again."
        : issue === "changed"
          ? "Your steps changed. Check your routine and try again."
          : issue === "unavailable"
            ? "Couldn’t confirm that change. Check your routine before trying again."
            : undefined;

    const zoneButton = Button(h, {
      label: timeZoneBlocked ? "Refresh time zone" : "Dismiss",
      disabled: busy,
      onPress: timeZoneBlocked
        ? TaskRoutineMessage.RequestedTimeZoneRefresh()
        : TaskRoutineMessage.DismissedTimeZoneError(),
    });

    const zoneAction =
      model.rejectedTimeZone === null
        ? undefined
        : View.build(h.div.on("keydown", ignoreHeldKeys, { preventDefault: true }), [zoneButton]);

    const problemAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: problem,
      action: zoneAction,
    });

    const loadAlert = Alert(h, {
      tone: "warning",
      live: true,
      message: unavailable ? "Couldn’t load your routine." : undefined,
      action: Button(h, {
        label: "Try again",
        disabled: model.pending !== null && !model.retrying,
        pending: model.retrying,
        onPress: TaskRoutineMessage.ClickedRetryRead(),
      }),
    });

    return h.section
      .class("routine-panel")
      .attrs({
        "data-density": density,
        "aria-labelledby": headingId,
        id: h.id("routine-panel"),
        tabindex: "-1",
        "data-screensaver-return": "",
      })
      .onMount(KeepPanelFocus({ controls, fallbackId: headingId }))
      .children(
        reportReadOutage(h, results, true),
        Stack(h, {
          children: [
            Heading(h, { id: headingId, level: 2, children: ["Today’s routine"] }),
            selected === undefined
              ? null
              : h.div.class("routine-person").children(
                  Row(h, {
                    justify: "between",
                    children: [
                      Row(h, {
                        gap: "small",
                        children: [
                          Avatar(h, {
                            name: selected.name,
                            color: selected.colour,
                            decorative: true,
                          }),
                          Text(h, { strong: true, children: [selected.name] }),
                        ],
                      }),
                      Button(h, {
                        label: "Change person",
                        ref: ChangePersonButton,
                        onPress: TaskRoutineMessage.ClickedChangeMember(),
                      }),
                    ],
                  }),
                ),
            problemAlert,
            loadAlert,
            HiddenText(h, {
              element: h.p.attr("role", "status"),
              children: [
                model.pending !== null
                  ? waiting()
                  : unavailable && model.retrying
                    ? "Retrying routine…"
                    : null,
              ],
            }),
            !unavailable && (loading || (selected !== undefined && day === undefined))
              ? Text(h, {
                  element: h.p.attr("role", "status"),
                  children: ["Loading your routine…"],
                })
              : selected === undefined
                ? !unavailable || memberList.length > 0
                  ? personPicker()
                  : null
                : data === undefined
                  ? null
                  : renderRoutine(),
            Stack(h, {
              element: h.div.attr("hidden", selected === undefined || cardsHidden ? "" : undefined),
              children: [
                selected !== undefined &&
                  TaskStreaksNoDeps(h, {
                    props: {
                      target: TaskStreakAudience.Personal({
                        memberId: selected.id,
                        version: selected.version,
                      }),
                      timeZone,
                      day: day ?? null,
                      zoneVersion: h.props.zoneReview?.version,
                      density,
                    },
                  }),
                selected !== undefined &&
                  RewardsProgressNoDeps(h, {
                    key: JSON.stringify([selected.id, selected.version]),
                    props: { memberId: selected.id, mode: "routine", density },
                  }),
              ],
            }),
          ],
        }),
      );
  },
});

export const taskRoutineLayer = Layer.mergeAll(
  GetTaskRoutine.layer,
  RefreshRoutine.layer,
  WriteRoutineStep.layer,
  taskStreaksLayer,
  rewardsProgressLayer,
);

export const TaskRoutine = TaskRoutineNoDeps.pipe(
  Component.provide(
    Layer.merge(ListMembers.layer, taskRoutineLayer).pipe(
      Layer.provide([MembersApi.layer, TasksApi.layer]),
    ),
  ),
);
