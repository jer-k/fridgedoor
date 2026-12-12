import { MemberAvatar } from "#components/member-avatar";
import { ListMembers } from "#queries/list-members";
import { ListTaskOccurrences, ListTasks } from "#queries/task-board";
import { Id } from "@fridgedoor/domain/calendar";
import {
  partOfDayEndHour,
  type Task,
  TaskOccurrence,
  TaskOccurrenceQuery,
  TaskSlot,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { Api } from "../services/api.ts";
import { boardRange, dayLabel } from "./board-time.ts";
import { writeTaskCompletion } from "./task-completion.ts";
import "./task-routine.css";

const Scope = Schema.Struct({
  memberId: Id,
  day: TaskOccurrence.fields.day,
});

const StepAction = Schema.Struct({
  ...Scope.fields,
  occurrenceId: Id,
  status: Schema.Literals(["done", "undo"]),
  finishedAt: TaskSlot.fields.at,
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
  FinishedWrite: { ...Scope.fields, issue: Schema.NullOr(WriteIssue) },
  RequestedRefresh: {},
  IgnoredRepeat: {},
});

type Step = {
  readonly occurrence: TaskOccurrence;
  readonly slot: typeof TaskSlot.Type;
};

const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b));

const partOrder = (part: TaskOccurrence["partOfDay"]) =>
  part === null ? 25 : partOfDayEndHour[part];

const unfinished = ({ slot }: Step) => slot.status === "pending" || slot.status === "late";

const finished = ({ slot }: Step) => slot.status === "done" || slot.status === "skipped";

function routineSteps(
  tasks: ReadonlyArray<Task>,
  occurrences: ReadonlyArray<TaskOccurrence>,
  { memberId, day }: typeof Scope.Type,
) {
  const positions = new Map<string, number>();

  for (const { id, position, completion, assignees } of tasks) {
    if (completion === "each" && assignees.includes(memberId)) positions.set(id, position);
  }

  return occurrences
    .flatMap<Step>((occurrence) => {
      if (
        occurrence.day !== day ||
        occurrence.completion !== "each" ||
        !positions.has(occurrence.taskId)
      )
        return [];

      const slot = occurrence.slots.find((slot) => slot.memberId === memberId);

      return slot === undefined ? [] : [{ occurrence, slot }];
    })
    .sort(
      ({ occurrence: a }, { occurrence: b }) =>
        partOrder(a.partOfDay) - partOrder(b.partOfDay) ||
        (positions.get(a.taskId) ?? 0) - (positions.get(b.taskId) ?? 0) ||
        compareText(a.taskId, b.taskId) ||
        compareText(a.id, b.id),
    );
}

function targetStep(steps: ReadonlyArray<Step>, action: typeof StepAction.Type) {
  const step =
    action.status === "done"
      ? steps.find(unfinished)
      : steps.find((step) => finished(step) && step.occurrence.id === action.occurrenceId);

  return step?.occurrence.id === action.occurrenceId && step.slot.at === action.finishedAt
    ? step
    : undefined;
}

const currentResult = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

const dayRange = (now: number, timeZone: string) => {
  const { days, from, to } = boardRange(now, timeZone, "today");

  return { day: days[0], from, to, timeZone };
};

const routineQueries = [ListMembers, ListTasks, ListTaskOccurrences];

export class RefreshRoutine extends Command.Service<RefreshRoutine>()("tasks/RefreshRoutine", {
  invalidates: () => routineQueries,
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class WriteRoutineStep extends Command.Service<WriteRoutineStep>()(
  "tasks/WriteRoutineStep",
  {
    args: { ...StepAction.fields, timeZone: TaskOccurrenceQuery.fields.timeZone },
    success: TaskRoutineMessage,
    invalidates: () => routineQueries,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Api, (api) =>
      Effect.fnUntraced(function* ({ timeZone, ...action }) {
        const { memberId, day, status } = action;

        const write = Effect.gen(function* () {
          const range = dayRange(yield* Clock.currentTimeMillis, timeZone);

          if (range.day !== day) return yield* Effect.fail("changed" as const);

          const { from, to } = range;

          const { tasks, occurrences } = yield* Effect.all(
            {
              tasks: api.tasks.list(),
              occurrences: api.tasks.occurrences({
                query: { from, to, timeZone, members: [memberId] },
              }),
            },
            { concurrency: 2 },
          );

          const step = targetStep(routineSteps(tasks, occurrences, action), action);
          const now = yield* Clock.currentTimeMillis;

          if (step === undefined || dayRange(now, timeZone).day !== day)
            return yield* Effect.fail("changed" as const);

          const { taskId, occurrenceKey, partOfDay } = step.occurrence;

          yield* writeTaskCompletion(api, {
            status,
            target: { taskId, occurrenceKey, partOfDay, memberId },
            timeZone,
            expectedPersonalSlot: memberId,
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
                    : ("unavailable" as const),
              }),
            ),
            Effect.sleep("650 millis"),
          ],
          { concurrency: 2 },
        );

        return TaskRoutineMessage.FinishedWrite({ memberId, day, issue });
      }),
    ),
  );
}

const partNames = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
} as const;

const partName = ({ partOfDay }: TaskOccurrence) =>
  partOfDay === null ? "Anytime" : partNames[partOfDay];

const Routine = Html.component({
  name: "TaskRoutine",
  props: Schema.Struct({
    now: Schema.NullOr(Schema.Finite),
    timeZone: TaskOccurrenceQuery.fields.timeZone,
    density: Schema.optional(Schema.Literal("wall")),
    disabled: Schema.Boolean,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    memberId: Schema.NullOr(Id),
    pending: Schema.Boolean,
    error: Schema.NullOr(ScopedIssue),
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
    tasks: {
      query: ListTasks,
      args: ({ model }) => (model.open && model.memberId !== null ? {} : undefined),
    },
    occurrences: {
      query: ListTaskOccurrences,
      dropPrevious: true,
      args: ({ model, props }) => {
        if (!model.open || model.memberId === null || props.now === null) return undefined;

        const { from, to, timeZone } = dayRange(props.now, props.timeZone);

        return { from, to, timeZone, members: [model.memberId] };
      },
    },
  },
});

export const TaskRoutineNoDeps = Routine.make({
  init: () => ({ open: false, memberId: null, pending: false, error: null }),
  update: {
    RequestedOpen: ($) =>
      $.props.disabled || $.model.open
        ? $.model
        : $.evolve({ open: true }).run(RefreshRoutine.make()),
    RequestedClose: ($) =>
      $.model.pending ? $.model : $.evolve({ open: false, memberId: null, error: null }),
    PickedMember: ($, { memberId }) =>
      !$.model.open ||
      $.model.memberId !== null ||
      $.model.pending ||
      !currentResult($.queries.members)?.some(({ id }) => id === memberId)
        ? $.model
        : $.evolve({ memberId, error: null }),
    ClickedChangeMember: ($) =>
      $.model.pending ? $.model : $.evolve({ memberId: null, error: null }),
    LoadedMembers: ($, { ids }) =>
      $.model.memberId === null || ids.includes($.model.memberId)
        ? $.model
        : $.evolve({ memberId: null, error: null }),
    ClickedStepAction: ($, action) => {
      const { now, timeZone } = $.props;
      const { open, memberId, pending } = $.model;

      if (
        !open ||
        pending ||
        now === null ||
        memberId !== action.memberId ||
        dayRange(now, timeZone).day !== action.day
      )
        return $.model;

      const members = currentResult($.queries.members);
      const tasks = currentResult($.queries.tasks);
      const occurrences = currentResult($.queries.occurrences);

      if (
        !members?.some(({ id }) => id === memberId) ||
        tasks === undefined ||
        occurrences === undefined ||
        targetStep(routineSteps(tasks, occurrences, action), action) === undefined
      )
        return $.model;

      return $.evolve({ pending: true, error: null }).run(
        WriteRoutineStep.make({
          day: action.day,
          memberId: action.memberId,
          occurrenceId: action.occurrenceId,
          finishedAt: action.finishedAt,
          status: action.status,
          timeZone,
        }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    FinishedWrite: ($, { memberId, day, issue }) => {
      const { now, timeZone } = $.props;

      const sameRoutine =
        $.model.memberId === memberId && now !== null && dayRange(now, timeZone).day === day;

      return $.evolve({
        pending: false,
        error: sameRoutine && issue !== null ? { memberId, day, issue } : null,
      });
    },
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
    const { members, tasks, occurrences } = h.queries;
    const { now, timeZone, density } = h.props;
    const memberList = AsyncResult.isSuccess(members) ? members.value : [];
    const selected = memberList.find(({ id }) => id === model.memberId);
    const day = now === null ? undefined : dayRange(now, timeZone).day;

    const results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>> =
      selected === undefined ? [members] : [members, tasks, occurrences];

    const loading = results.some((result) => AsyncResult.isInitial(result));
    const unavailable = results.some((result) => AsyncResult.isFailure(result));
    const busy = model.pending || results.some((result) => result.waiting);

    const steps =
      selected === undefined ||
      day === undefined ||
      !AsyncResult.isSuccess(tasks) ||
      !AsyncResult.isSuccess(occurrences)
        ? []
        : routineSteps(tasks.value, occurrences.value, { memberId: selected.id, day });

    const todo = steps.filter(unfinished);
    const [current, next] = todo;
    const finishedSteps = steps.filter(finished);
    const total = todo.length + finishedSteps.length;

    const issue =
      model.error?.day === day && model.error?.memberId === selected?.id
        ? model.error?.issue
        : undefined;

    const stepButton = ({ occurrence, slot }: Step, status: (typeof StepAction.Type)["status"]) =>
      h.button
        .class("editor-button", status === "done" && "editor-primary")
        .attrs({
          type: "button",
          "aria-label":
            status === "done"
              ? `Mark ${occurrence.title} done`
              : `Undo ${occurrence.title} (${partName(occurrence)})`,
          "aria-disabled": busy ? "true" : undefined,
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
          !busy && selected !== undefined && day !== undefined
            ? TaskRoutineMessage.ClickedStepAction({
                day,
                memberId: selected.id,
                occurrenceId: occurrence.id,
                status,
                finishedAt: slot.at,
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

    const routine = () =>
      h.div.class("routine-steps").children(
        total === 0
          ? h.p.attr("role", "status").children("You have no personal steps today.")
          : h.div.class("routine-progress").children(
              h.p.attr("role", "status").children(`${finishedSteps.length} of ${total} finished`),
              h.progress.attrs({
                "aria-label": "Routine progress",
                value: String(finishedSteps.length),
                max: String(total),
              }),
            ),
        current === undefined
          ? total === 0
            ? null
            : h.h3.class("routine-all-done").children("You finished today’s routine!")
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
        next === undefined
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
                  h.header
                    .class("routine-header")
                    .children(
                      h.div(
                        dialog.title(h.h2).children("Today’s routine"),
                        day === undefined
                          ? null
                          : h.p.class("routine-part").children(dayLabel(day)),
                      ),
                      dialog
                        .close(h.button.class("editor-button"))
                        .disabled(model.pending)
                        .children("Close"),
                    ),
                  selected === undefined
                    ? null
                    : h.div
                        .class("routine-person")
                        .children(
                          h.span(
                            MemberAvatar(h, { member: selected, decorative: true }),
                            h.strong(selected.name),
                          ),
                          h.button
                            .class("editor-button")
                            .attr("type", "button")
                            .disabled(model.pending)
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
                  model.pending ? h.p.attr("role", "status").children("Saving your step…") : null,
                  unavailable
                    ? h.div(
                        h.p.attr("role", "status").children("Couldn’t load your routine."),
                        h.button
                          .class("editor-button")
                          .attr("type", "button")
                          .disabled(model.pending)
                          .on("click", TaskRoutineMessage.RequestedRefresh())
                          .children("Try again"),
                      )
                    : loading || (selected !== undefined && day === undefined)
                      ? h.p.attr("role", "status").children("Loading your routine…")
                      : selected === undefined
                        ? personPicker()
                        : routine(),
                ),
            ),
          ),
        ),
    });
  },
});

export const TaskRoutine = TaskRoutineNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListMembers.layer,
      ListTasks.layer,
      ListTaskOccurrences.layer,
      RefreshRoutine.layer,
      WriteRoutineStep.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
