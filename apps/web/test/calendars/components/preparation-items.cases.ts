import { Member } from "@fridgedoor/domain/members";
import {
  PreparationAvailable,
  PreparationChange,
  PreparationChecklist,
  PreparationCompletion,
  PreparationItem,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Layer, Ref, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Query, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  PreparationItemsMessage,
  PreparationItemsNoDeps,
  PreparationMissing,
  SetPreparationCompletion,
} from "#calendars/components/preparation-items";
import { GetDeparturePreparation } from "#calendars/queries/get-departure-preparation";

const members = [
  { id: "robin", name: "Robin", version: "member-1", colour: "#27634c" },
  { id: "jules", name: "Jules", version: "member-2", colour: "#73558c" },
];

const target = (
  taskId: string,
  memberId: string,
  memberVersion: string,
  partOfDay: "morning" | "afternoon" | "evening" | null,
) => ({
  taskId,
  occurrenceKey: "once" as const,
  partOfDay,
  memberId,
  taskVersion: `${taskId}-version`,
  memberVersion,
});

const pending = PreparationItem.make({
  title: "Pack swim bag",
  target: target("swim-bag", "robin", "member-1", "afternoon"),
  linkId: "swim-bag-link",
  status: "pending",
  slotVersion: null,
});

const done = PreparationItem.make({
  title: "Bring signed permission slip",
  target: target("permission-slip", "jules", "member-2", "morning"),
  linkId: "permission-link",
  status: "done",
  slotVersion: "slot-2",
});

const skipped = PreparationItem.make({
  title: "Charge headphones",
  target: target("headphones", "robin", "member-1", "evening"),
  linkId: "headphones-link",
  status: "skipped",
  slotVersion: "slot-3",
});

export const populatedPreparation = PreparationChecklist.make({
  eventVersion: "event-4",
  travelVersion: "travel-2",
  departure: {
    calendarId: "family",
    uid: "swim-lesson",
    recurrenceKey: "Z:2026-12-31T18:00:00Z",
    title: "Swim lesson",
    startInstant: "2026-12-31T18:00:00Z",
    departureInstant: "2026-12-31T17:35:00Z",
    travelMinutes: 25,
  },
  items: [pending, done, skipped],
  progress: { pending: 1, done: 1, skipped: 1 },
});

const completedPreparation = PreparationChecklist.make({
  ...populatedPreparation,
  items: [
    { ...pending, status: "done", slotVersion: "slot-4" },
    done,
    { ...skipped, status: "done", slotVersion: "slot-5" },
  ],
  progress: { pending: 0, done: 3, skipped: 0 },
});

const emptyPreparation = PreparationChecklist.make({
  ...populatedPreparation,
  items: [],
  progress: { pending: 0, done: 0, skipped: 0 },
});

const recoveryPreparation = PreparationChecklist.make({
  ...populatedPreparation,
  items: [pending],
  progress: { pending: 1, done: 0, skipped: 0 },
});

export const preparationItemsExampleProps = Schema.Struct({
  checklist: Schema.NullOr(PreparationChecklist),
  members: Schema.Array(Member),
  timeZone: PreparationCompletion.fields.timeZone,
  canComplete: Schema.Boolean,
  waiting: Schema.Boolean,
  readOnly: Schema.optionalKey(Schema.Boolean),
  missing: Schema.optional(PreparationMissing),
  taskBoardHref: Schema.optional(Schema.String),
  unlink: Schema.optional(
    Schema.Struct({ version: PreparationChange.fields.version, enabled: Schema.Boolean }),
  ),
  completion: Schema.optionalKey(Schema.Literals(["confirmed", "lost-reply"])),
  readingDistance: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
});

const Outcome = PreparationItemsMessage.cases.FinishedCompletion.fields.outcome;

const progressOf = (items: ReadonlyArray<typeof PreparationItem.Type>) => ({
  pending: items.filter(({ status }) => status === "pending").length,
  done: items.filter(({ status }) => status === "done").length,
  skipped: items.filter(({ status }) => status === "skipped").length,
});

const storyLayer = (props: typeof preparationItemsExampleProps.Type) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const current = yield* Ref.make(props.checklist);
      const attempts = yield* Ref.make(0);

      const read = GetDeparturePreparation.toLayer(() =>
        Ref.get(current).pipe(
          Effect.flatMap((checklist) =>
            checklist === null
              ? Effect.die("The story requested a missing preparation checklist")
              : Effect.succeed(
                  PreparationAvailable.make({
                    ...checklist,
                    version: "story-plan-1",
                    canLink: true,
                  }),
                ),
          ),
        ),
      );

      const complete = SetPreparationCompletion.toLayer((attempt) =>
        Effect.gen(function* () {
          const count = yield* Ref.getAndUpdate(attempts, (previous) => previous + 1);

          if (props.completion === "lost-reply" && count === 0)
            return PreparationItemsMessage.FinishedCompletion({
              outcome: Outcome.Unconfirmed({
                attempt: { ...attempt, operationId: "86dadbe0-7855-4b9e-bd77-a24e1c990987" },
              }),
            });

          yield* Ref.update(current, (checklist) => {
            if (checklist === null) return checklist;

            const items = checklist.items.map((item) =>
              item.linkId === attempt.params.linkId
                ? {
                    ...item,
                    status: attempt.payload.status,
                    slotVersion: `story-slot-${count + 1}`,
                  }
                : item,
            );

            return PreparationChecklist.make({ ...checklist, items, progress: progressOf(items) });
          });

          return PreparationItemsMessage.FinishedCompletion({ outcome: Outcome.Confirmed() });
        }),
      );

      return Layer.mergeAll(read, complete, Query.layer());
    }),
  );

const ExampleMessage = UiSchema.TaggedEnum({ RequestedUnlink: { linkId: Schema.String } });

export const PreparationItemsExample = Html.component({
  name: "PreparationItemsExample",
  props: preparationItemsExampleProps,
  model: Schema.NullOr(Schema.String),
  message: ExampleMessage,
  queries: {
    checklist: {
      query: GetDeparturePreparation,
      args: ({ props }) =>
        props.checklist === null
          ? undefined
          : {
              calendarId: props.checklist.departure.calendarId,
              uid: props.checklist.departure.uid,
            },
    },
  },
})
  .make({
    init: () => null,
    update: {
      RequestedUnlink: ($, { linkId }) => {
        const title = $.props.checklist?.items.find((item) => item.linkId === linkId)?.title;

        return title === undefined ? $.model : `Requested unlink for ${title}.`;
      },
    },
    view: (h, status) => {
      const { completion: _completion, readingDistance, ...props } = h.props;

      const checklist =
        AsyncResult.isSuccess(h.queries.checklist) &&
        Schema.is(PreparationAvailable)(h.queries.checklist.value)
          ? h.queries.checklist.value
          : props.checklist;

      return h.div
        .class("box-border grid w-full min-w-0 gap-2")
        .attr("data-density", readingDistance === "wall" ? "wall" : undefined)
        .children(
          PreparationItemsNoDeps(h, {
            props: {
              ...props,
              checklist,
            },
            onEmit: {
              RequestedUnlink: ({ linkId }) => ExampleMessage.RequestedUnlink({ linkId }),
              Opened: () => undefined,
              Closed: () => undefined,
            },
          }),
          h.output.attrs({ role: "status", "aria-label": "Unlink request" }).children(status ?? ""),
        );
    },
  })
  .pipe(Component.provide(storyLayer));

const common = {
  members,
  timeZone: "America/Los_Angeles",
  canComplete: true,
  waiting: false,
} as const;

export const PreparationItemsCases = Case.make(PreparationItemsExample, {
  "calendar-inline": {
    props: {
      ...common,
      checklist: populatedPreparation,
      unlink: { version: "plan-3", enabled: true },
    },
  },
  "today-dialog": {
    props: { ...common, checklist: populatedPreparation, taskBoardHref: "/tasks" },
  },
  completed: {
    props: { ...common, checklist: completedPreparation },
  },
  empty: {
    props: { ...common, checklist: emptyPreparation },
  },
  loading: {
    props: { ...common, checklist: null, taskBoardHref: "/tasks", missing: "loading" },
  },
  unavailable: {
    props: { ...common, checklist: null, taskBoardHref: "/tasks", missing: "unavailable" },
  },
  "lost-reply": {
    props: {
      ...common,
      checklist: recoveryPreparation,
      taskBoardHref: "/tasks",
      completion: "lost-reply",
    },
  },
  "read-only": {
    props: {
      ...common,
      checklist: populatedPreparation,
      taskBoardHref: "/tasks",
      canComplete: false,
      readOnly: true,
    },
  },
} as const);
