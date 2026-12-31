import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { UtcValue } from "@fridgedoor/calendar/model";
import { Effect, Layer, Schema } from "effect";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { TaskBoardNoDeps } from "#tasks/components/task-board";
import {
  boardFake,
  boardProps,
  chores,
  day,
  exampleOccurrence,
  household,
  personView,
  longNamedView,
  savedViews,
  routinesView,
  sharedDone,
} from "./board-fixtures.ts";

const ExampleMessage = UiSchema.TaggedEnum({
  RequestedViewTaskBoard: { viewId: Schema.optional(Schema.String) },
});

const TaskBoardExample = Html.component({
  name: "TaskBoardExample",
  model: Schema.Struct({ viewId: Schema.optional(Schema.String) }),
  props: Schema.Struct({
    viewId: Schema.optional(Schema.String),
    live: Schema.optional(Schema.Boolean),
    density: Schema.optional(Schema.Literal("wall")),
    width: Schema.optional(Schema.String),
    error: Schema.optional(Schema.Literal("unavailable")),
  }),
  message: ExampleMessage,
}).make({
  init: ({ props }) => ({ viewId: props.viewId }),
  update: { RequestedViewTaskBoard: ($, { viewId }) => $.evolve({ viewId }) },
  view: (h, { viewId }) =>
    h.main
      .style({
        maxWidth: h.props.width ?? "none",
        margin: "auto",
        paddingInline: "1rem",
      })
      .children(
        TaskBoardNoDeps(h, {
          props: {
            ...boardProps,
            live: h.props.live ?? false,
            viewId,
            density: h.props.density,
            initialError: h.props.error,
          },
          onEmit: {
            RequestedView: ({ viewId }) => ExampleMessage.RequestedViewTaskBoard({ viewId }),
          },
        }),
      ),
});

const compactMembers = household.map((member) =>
  member.id === "rosa" ? { ...member, name: "Rosemary Featherstonehaugh" } : member,
);

const compactChores = [
  ...chores.map((item) => (item.id === sharedDone.id ? sharedDone : item)),
  exampleOccurrence("dishwasher", {
    title: "Unload the dishwasher",
    icon: "🍽️",
    assignees: ["ada"],
    slots: [{ memberId: null, status: "done", completedBy: "max", at: null }],
  }),
  exampleOccurrence("recycling-bins", {
    title: "Take the recycling bins to the end of the driveway",
    icon: "♻️",
    assignees: ["ada"],
    due: UtcValue.make({ value: `${day}T09:30:00Z` }),
    dueInstant: `${day}T09:30:00Z`,
    slots: [{ memberId: null, status: "late", completedBy: null, at: null }],
  }),
  exampleOccurrence("picnic", {
    title: "Pack the cooler and refill everyone's water bottles for the picnic",
    icon: "🧺",
    partOfDay: "morning",
    due: UtcValue.make({ value: `${day}T10:45:00Z` }),
    dueInstant: `${day}T10:45:00Z`,
    assignees: ["ada", "max"],
    completion: "each",
    slots: [
      { memberId: "ada", status: "pending", completedBy: null, at: null },
      { memberId: "max", status: "pending", completedBy: null, at: null },
    ],
  }),
];

const compactCards = boardFake(compactChores, compactMembers);

export const { "task-tabs": TaskTabsCase } = Case.make(TaskBoardExample, {
  "task-tabs": {
    props: { viewId: longNamedView.id, width: "320px" },
    layer: Layer.merge(
      boardFake(chores, undefined, [...savedViews, longNamedView]),
      GetTaskRoutine.toLayer((query) => {
        const steps = chores.flatMap((occurrence) =>
          occurrence.slots.flatMap((slot) =>
            slot.memberId === query.memberId
              ? [
                  {
                    occurrence: { ...occurrence, day: query.day },
                    slot: { ...slot, memberId: query.memberId },
                  },
                ]
              : [],
          ),
        );

        return Effect.succeed({
          ...query,
          steps,
          current: steps[0] ?? null,
          next: steps[1] ?? null,
          progress: { finished: 0, total: steps.length },
        });
      }),
    ),
  },
});

export const TaskBoardCases = Case.make(TaskBoardExample, {
  editable: { props: {}, layer: boardFake(chores, undefined, undefined, undefined, "editable") },
  "settled-and-draggable": {
    props: {},
    layer: boardFake(
      chores,
      undefined,
      [{ ...personView, settled: true }, routinesView],
      undefined,
      "editable",
    ),
  },
  "sorted-by-title": {
    props: {},
    layer: boardFake(chores, undefined, [{ ...personView, sort: "title" }, ...savedViews.slice(1)]),
  },
  "recovering-conflict": {
    props: { live: true },
    layer: boardFake(chores, undefined, undefined, undefined, "conflict"),
  },
  "empty-household": { props: {}, layer: boardFake([], []) },
  "by-person": { props: {}, layer: boardFake(chores) },
  "by-time-of-day": { props: { viewId: routinesView.id }, layer: boardFake(chores) },
  "shared-done": { props: {}, layer: boardFake([sharedDone]) },
  "all-done": {
    props: {},
    layer: boardFake(
      chores.map((item) => ({
        ...item,
        slots: item.slots.map((slot) => ({ ...slot, status: "done", completedBy: slot.memberId })),
      })),
    ),
  },
  "late-and-missed": {
    props: { viewId: routinesView.id },
    layer: boardFake([
      ...chores,
      exampleOccurrence("Laundry", {
        icon: "🧺",
        day: "2026-11-30",
        slots: [{ memberId: null, status: "late", completedBy: null, at: null }],
      }),
      exampleOccurrence("Stretch", {
        icon: "🤸",
        day: "2026-11-30",
        partOfDay: "morning",
        slots: [{ memberId: null, status: "missed", completedBy: null, at: null }],
      }),
    ]),
  },
  wall: {
    props: { density: "wall" },
    layer: boardFake(
      chores.map((item) => {
        if (item.id === sharedDone.id) return sharedDone;

        return {
          ...item,
          slots: item.slots.map((slot) => {
            if (item.id === "teeth" && slot.memberId === "max") {
              return { ...slot, status: "done", completedBy: "max" };
            }

            return item.id === "toy" ? { ...slot, status: "skipped" } : slot;
          }),
        };
      }),
    ),
  },
  "portrait-phone": { props: { width: "358px" }, layer: boardFake(chores) },
  "compact-cards": { props: {}, layer: compactCards },
  "compact-cards-wall": { props: { density: "wall" }, layer: compactCards },
  "error-toast": { props: { error: "unavailable" }, layer: boardFake(chores) },
});
