import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { TaskStore } from "./store.ts";

export const TasksHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "tasks",
  Effect.fn(function* (handlers) {
    const store = yield* TaskStore;

    return handlers
      .handle("list", store.listTasks)
      .handle("get", ({ params }) => store.getTask(params.taskId))
      .handle("create", ({ payload: { id, ...details } }) => store.createTask(id, details))
      .handle("update", ({ params, payload: { version, ...details } }) =>
        store.updateTask(params.taskId, details, version),
      )
      .handle("remove", ({ params, query }) => store.removeTask(params.taskId, query.version))
      .handle("reorder", ({ payload }) => store.reorder(payload))
      .handle("occurrences", ({ query }) => store.occurrences(query))
      .handle("routine", ({ query }) => store.routine(query))
      .handle("streaks", ({ query }) => store.streaks(query))
      .handle("complete", ({ payload, query: { timeZone, expectedPersonalSlot, guard } }) =>
        store.complete(payload, timeZone, expectedPersonalSlot, guard),
      )
      .handle(
        "undo",
        ({ query: { timeZone, expectedPersonalSlot, guard, partOfDay, ...target } }) =>
          store.undo(
            { ...target, partOfDay: partOfDay ?? null },
            timeZone,
            expectedPersonalSlot,
            guard,
          ),
      );
  }),
);

export const TaskViewsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "taskViews",
  Effect.fn(function* (handlers) {
    const store = yield* TaskStore;

    return handlers
      .handle("list", store.listViews)
      .handle("create", ({ payload: { id, ...details } }) => store.createView(id, details))
      .handle("update", ({ params, payload: { version, ...details } }) =>
        store.updateView(params.viewId, details, version),
      )
      .handle("remove", ({ params, query }) => store.removeView(params.viewId, query.version));
  }),
);

export const TaskRecognitionHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "taskRecognition",
  Effect.fn(function* (handlers) {
    const store = yield* TaskStore;

    return handlers
      .handle("list", ({ query }) => store.listRecognition(query))
      .handle("set", ({ payload }) => store.setRecognition(payload));
  }),
);
