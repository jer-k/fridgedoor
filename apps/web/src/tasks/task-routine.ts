import { ZoneReview, RejectedZone, zoneReviewBlocked } from "#domain/zone-review";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { MemberAvatar } from "#components/member-avatar";
import { ListMembers } from "#queries/list-members";
import { GetTaskRoutine, ListTaskOccurrences, ReadTaskStreaks } from "#queries/task-board";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import {
  TaskCompletionGuard,
  TaskRoutineQuery,
  TaskSlot,
  type VersionedTaskRoutine as RoutineData,
  type VersionedTaskRoutineStep as RoutineStep,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { RefreshHouseholdTimeZone } from "../household/household-time-zone-scope.ts";
import {
  RefreshRewardsProgress,
  RewardsProgressNoDeps,
  rewardsProgressLayer,
} from "../rewards/rewards-progress.ts";
import { MembersApi, TasksApi } from "../services/api.ts";
import { dayLabel, localDay } from "./board-time.ts";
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

const WriteIssue = Schema.Literals(["changed", "unavailable"]);

const ScopedIssue = Schema.Struct({ ...Scope.fields, issue: WriteIssue });

export const TaskRoutineMessage = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  PickedMember: { memberId: Id },
  ClickedChangeMember: {},
  LoadedMembers: { ids: Schema.Array(Id) },
  ClickedStepAction: StepAction.fields,
  FinishedWrite: { ...WriteScope.fields, issue: Schema.NullOr(WriteIssue) },
  RejectedWriteTimeZone: { ...WriteScope.fields, version: Schema.optional(Schema.Natural) },
  DismissedTimeZoneError: {},
  RequestedTimeZoneRefresh: {},
  RequestedRefresh: {},
  IgnoredRepeat: {},
});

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

const partName = ({ partOfDay }: RoutineStep["occurrence"]) =>
  partOfDay === null ? "Anytime" : partNames[partOfDay];

const Routine = Html.component({
  name: "TaskRoutine",
  props: Schema.Struct({
    now: Schema.NullOr(Schema.Finite),
    zoneReview: Schema.optional(ZoneReview),
    timeZone: TaskRoutineQuery.fields.timeZone,
    density: Schema.optional(Schema.Literal("wall")),
    disabled: Schema.Boolean,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    memberId: Schema.NullOr(Id),
    pending: Schema.NullOr(WriteScope),
    error: Schema.NullOr(ScopedIssue),
    rejectedTimeZone: Schema.NullOr(RejectedZone),
  }),
  message: TaskRoutineMessage,
  restore: false,
  queries: {
    members: {
      query: ListMembers,
      args: ({ model }) => (model.open ? {} : undefined),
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
        if (!model.open || model.memberId === null || props.now === null) return undefined;

        const { timeZone, now } = props;

        return {
          day: localDay(now, timeZone),
          timeZone,
          memberId: model.memberId,
          zoneVersion: props.zoneReview?.version,
        };
      },
    },
  },
});

export const TaskRoutineNoDeps = Routine.make({
  init: () => ({ open: false, memberId: null, pending: null, error: null, rejectedTimeZone: null }),
  update: {
    RequestedOpen: ($) =>
      $.props.disabled || $.model.open
        ? $.model
        : $.evolve({ open: true }).run(RefreshRoutine.make()),
    RequestedClose: ($) =>
      $.model.pending
        ? $.model
        : $.evolve({ open: false, memberId: null, error: null, rejectedTimeZone: null }),
    PickedMember: ($, { memberId }) =>
      !$.model.open ||
      $.model.memberId !== null ||
      $.model.pending ||
      !currentResult($.queries.members)?.some(({ id }) => id === memberId)
        ? $.model
        : $.evolve({ memberId, error: null }),
    ClickedChangeMember: ($) =>
      $.model.pending ? $.model : $.evolve({ memberId: null, error: null, rejectedTimeZone: null }),
    LoadedMembers: ($, { ids }) =>
      $.model.memberId === null || ids.includes($.model.memberId)
        ? $.model
        : $.evolve({ memberId: null, error: null, rejectedTimeZone: null }),
    ClickedStepAction: ($, { _tag, ...action }) => {
      const { now, timeZone } = $.props;
      const { open, memberId, pending, rejectedTimeZone } = $.model;

      if (
        !open ||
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

      return $.evolve({ pending: scope, error: null, rejectedTimeZone: null }).run(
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

      return $.evolve({
        pending: null,
        error: sameRoutine && issue !== null ? { memberId, day, issue } : null,
      }).run(RefreshRewardsProgress.make());
    },
    RejectedWriteTimeZone: ($, message) =>
      $.model.pending === null || !sameWriteScope($.model.pending, message)
        ? $.model
        : $.evolve({
            pending: null,
            rejectedTimeZone:
              message.memberId === $.model.memberId
                ? { timeZone: message.timeZone, version: message.version }
                : null,
          }).run(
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
      $.model.open
        ? $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop), RefreshRoutine.make())
        : $.model,
    RequestedRefresh: ($) => ($.model.open ? $.run(RefreshRoutine.make()) : $.model),
    IgnoredRepeat: ($) => $.model,
  },
  subscriptions: ({ model }) =>
    !model.open
      ? []
      : [
          HtmlSubscription.onVisibility((visible) =>
            visible ? TaskRoutineMessage.RequestedRefresh() : undefined,
          ),
          HtmlSubscription.onWindow("focus", TaskRoutineMessage.RequestedRefresh()),
        ],
  view: (h, model) => {
    const { members, routine } = h.queries;
    const { now, timeZone, density } = h.props;
    const memberList = AsyncResult.isSuccess(members) ? members.value : [];
    const selected = memberList.find(({ id }) => id === model.memberId);
    const day = now === null ? undefined : localDay(now, timeZone);

    const results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>> =
      selected === undefined ? [members] : [members, routine];

    const loading = results.some((result) => AsyncResult.isInitial(result));
    const unavailable = results.some((result) => AsyncResult.isFailure(result));
    const busy = model.pending !== null || results.some((result) => result.waiting);

    const timeZoneBlocked =
      zoneReviewBlocked(model.rejectedTimeZone, h.props) || currentResult(routine) === undefined;

    const stepBlocked = busy || timeZoneBlocked;

    const data = AsyncResult.isSuccess(routine) ? routine.value : undefined;
    const current = data?.current ?? null;
    const next = data?.next ?? null;
    const finishedSteps = data?.steps.filter(finished) ?? [];
    const { finished: finishedCount, total } = data?.progress ?? { finished: 0, total: 0 };

    const issue =
      model.error?.day === day && model.error?.memberId === selected?.id
        ? model.error?.issue
        : undefined;

    const stepButton = (
      { occurrence, slot }: RoutineStep,
      status: (typeof StepAction.Type)["status"],
    ) =>
      h.button
        .class("editor-button", status === "done" && "editor-primary")
        .attrs({
          type: "button",
          "data-completion-action": JSON.stringify([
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
          "aria-label":
            status === "done"
              ? `Mark ${occurrence.title} done`
              : `Undo ${occurrence.title} (${partName(occurrence)})`,
          "aria-disabled": stepBlocked ? "true" : undefined,
        })
        .on(
          "keydown",
          ({ key, repeat }) =>
            repeat && (key === "Enter" || key === " ")
              ? TaskRoutineMessage.IgnoredRepeat()
              : undefined,
          { preventDefault: true },
        )
        .on("click", () =>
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
            : undefined,
        )
        .children(status === "done" ? "Mark done" : "Undo");

    const personPicker = () =>
      memberList.length === 0
        ? h.p("Add a household member in Settings to start a routine.")
        : h.div.class("routine-members").children(
            h.h3("Whose routine?"),
            h.ul(
              memberList.map((member) =>
                h.li.key(member.id).children(
                  h.button
                    .class("editor-button routine-member")
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", TaskRoutineMessage.PickedMember({ memberId: member.id }))
                    .children(MemberAvatar(h, { member, decorative: true }), h.span(member.name)),
                ),
              ),
            ),
          );

    const renderRoutine = () =>
      h.div.class("routine-steps").children(
        total === 0
          ? h.p.attr("role", "status").children("You have no personal steps today.")
          : h.div.class("routine-progress").children(
              h.p.attr("role", "status").children(`${finishedCount} of ${total} finished`),
              h.progress.attrs({
                "aria-label": "Routine progress",
                value: String(finishedCount),
                max: String(total),
              }),
            ),
        current === null
          ? total > 0 && finishedCount === total
            ? h.h3.class("routine-all-done").children("You finished today’s routine!")
            : null
          : h.section
              .class("routine-current")
              .children(
                h.p.class("routine-part").children(`Do now · ${partName(current.occurrence)}`),
                h.h3(
                  current.occurrence.icon === undefined
                    ? null
                    : h.span.attr("aria-hidden", "true").children(`${current.occurrence.icon} `),
                  current.occurrence.title,
                ),
                current.occurrence.notes
                  ? h.p.class("routine-notes").children(current.occurrence.notes)
                  : null,
                stepButton(current, "done"),
              ),
        next === null
          ? null
          : h.div
              .class("routine-next")
              .children(
                h.p.class("routine-part").children(`Up next · ${partName(next.occurrence)}`),
                h.p(next.occurrence.title),
              ),
        finishedSteps.length === 0
          ? null
          : h.div
              .class("routine-finished")
              .children(
                h.h3("Finished steps"),
                h.ol(
                  finishedSteps.map((step) =>
                    h.li
                      .key(step.occurrence.id)
                      .children(
                        h.div(
                          h.strong(step.occurrence.title),
                          h.p
                            .class("routine-part")
                            .children(
                              `${partName(step.occurrence)} · ${step.slot.status === "skipped" ? "Skipped" : "Done"}`,
                            ),
                        ),
                        stepButton(step, "undo"),
                      ),
                  ),
                ),
              ),
      );

    return Dialog(h, {
      props: { open: model.open, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: () => TaskRoutineMessage.RequestedOpen(),
        RequestedClose: () => TaskRoutineMessage.RequestedClose(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div(
          dialog
            .trigger(h.button.class("editor-button routine-trigger"))
            .disabled(h.props.disabled)
            .children("My routine"),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport")).children(
              dialog
                .popup(h.div.class("editor-panel routine-panel"))
                .attrs({
                  "data-density": density,
                  "data-prevent-idle": model.open ? "" : undefined,
                })
                .children(
                  h.header.class("routine-header").children(
                    h.div(
                      dialog.title(h.h2).children("Today’s routine"),
                      day === undefined ? null : h.p.class("routine-part").children(dayLabel(day)),
                    ),
                    dialog
                      .close(h.button.class("editor-button"))
                      .attr("aria-disabled", model.pending === null ? undefined : "true")
                      .children("Close"),
                  ),
                  selected === undefined
                    ? null
                    : h.div.class("routine-person").children(
                        h.span(
                          MemberAvatar(h, { member: selected, decorative: true }),
                          h.strong(selected.name),
                        ),
                        h.button
                          .class("editor-button")
                          .attr("type", "button")
                          .disabled(model.pending !== null)
                          .on("click", TaskRoutineMessage.ClickedChangeMember())
                          .children("Change person"),
                      ),
                  issue === undefined
                    ? null
                    : h.p
                        .attr("role", "alert")
                        .children(
                          issue === "changed"
                            ? "Your steps changed. Check your routine and try again."
                            : "Couldn’t confirm that change. Check your routine before trying again.",
                        ),
                  model.rejectedTimeZone !== null &&
                    h.div(
                      h.p
                        .attr("role", "alert")
                        .children(
                          "The household time zone changed. Review your refreshed routine before trying again.",
                        ),
                      h.button
                        .class("editor-button")
                        .attr("type", "button")
                        .disabled(busy)
                        .on(
                          "click",
                          timeZoneBlocked
                            ? TaskRoutineMessage.RequestedTimeZoneRefresh()
                            : TaskRoutineMessage.DismissedTimeZoneError(),
                        )
                        .children(timeZoneBlocked ? "Refresh time zone" : "Dismiss"),
                    ),
                  model.pending !== null
                    ? h.p.attr("role", "status").children("Saving your step…")
                    : null,
                  unavailable
                    ? h.div(
                        h.p.attr("role", "status").children("Couldn’t load your routine."),
                        h.button
                          .class("editor-button")
                          .attr("type", "button")
                          .disabled(model.pending !== null)
                          .on("click", TaskRoutineMessage.RequestedRefresh())
                          .children("Try again"),
                      )
                    : loading || (selected !== undefined && day === undefined)
                      ? h.p.attr("role", "status").children("Loading your routine…")
                      : selected === undefined
                        ? personPicker()
                        : renderRoutine(),
                  model.open &&
                    selected !== undefined &&
                    !unavailable &&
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
                  model.open &&
                    selected !== undefined &&
                    RewardsProgressNoDeps(h, {
                      key: JSON.stringify([selected.id, selected.version]),
                      props: { memberId: selected.id, mode: "routine", density },
                    }),
                ),
            ),
          ),
        ),
    });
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
