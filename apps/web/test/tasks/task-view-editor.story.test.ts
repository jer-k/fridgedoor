import { Story } from "effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { EditorWriteError } from "../../src/tasks/editor-controls.ts";
import {
  SaveView,
  TaskViewEditorEvents,
  TaskViewEditorMessage,
  TaskViewEditorNoDeps,
} from "../../src/tasks/task-view-editor.ts";
import { personView } from "./board-fixtures.ts";
import { viewEditorProps } from "./task-view-editor.cases.ts";

it.effect("persists selected members and day parts with the view settings", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskViewEditorNoDeps, { ...viewEditorProps, view: personView });
    const { id, version, ...details } = personView;

    story
      .send(TaskViewEditorMessage.PickedGrouping({ groupBy: "due" }))
      .send(TaskViewEditorMessage.PickedRange({ range: "week" }))
      .send(TaskViewEditorMessage.ToggledMemberFilter())
      .send(TaskViewEditorMessage.PickedMembers({ members: ["ada"] }))
      .send(TaskViewEditorMessage.ToggledPartFilter())
      .send(TaskViewEditorMessage.PickedParts({ parts: ["morning"] }))
      .send(TaskViewEditorMessage.ToggledVisibility({ name: "showSkipped" }))
      .send(TaskViewEditorMessage.SubmittedView())
      .expectExact(SaveView)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          original: { id, version },
          details: {
            ...details,
            groupBy: "due",
            range: "week",
            filter: {
              ...details.filter,
              members: ["ada"],
              partsOfDay: ["morning"],
              showSkipped: false,
            },
          },
        }),
      )
      .fail(SaveView, EditorWriteError.Rejected({ reason: "Write failed." }));
  }),
);

it.effect("keeps the view draft and waits for a new version before retrying a conflict", () =>
  Effect.gen(function* () {
    const props = { ...viewEditorProps, view: personView };
    const story = yield* Story.make(TaskViewEditorNoDeps, props);

    const remote = {
      ...personView,
      version: "next",
      name: "Remote name",
      range: "week",
      position: 4,
    } as const;

    story
      .send(TaskViewEditorMessage.UpdatedName({ name: "My view" }))
      .send(TaskViewEditorMessage.SubmittedView())
      .expectExact(SaveView)
      .fail(SaveView, EditorWriteError.Conflict())
      .send(TaskViewEditorMessage.SubmittedView())
      .expectNone()
      .props({ ...props, view: remote })
      .send(TaskViewEditorMessage.SubmittedView())
      .expectExact(SaveView)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toMatchObject({
          original: { id: remote.id, version: remote.version },
          details: { name: "My view", range: personView.range, position: remote.position },
        }),
      )
      .resolve(SaveView, { ...remote, name: "My view", range: personView.range })
      .emitted(TaskViewEditorEvents.RequestedClose());
  }),
);

it.effect("saves a new view for up-for-grabs tasks only", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskViewEditorNoDeps, viewEditorProps);

    story
      .send(TaskViewEditorMessage.UpdatedName({ name: "Up for grabs" }))
      .send(TaskViewEditorMessage.ToggledMemberFilter())
      .send(TaskViewEditorMessage.SubmittedView())
      .expectExact(SaveView)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toMatchObject({
          original: null,
          details: {
            name: "Up for grabs",
            position: viewEditorProps.position,
            filter: { members: [], includeUnassigned: true },
          },
        }),
      )
      .resolve(SaveView, personView)
      .emitted(TaskViewEditorEvents.Created({ viewId: personView.id }));
  }),
);

it.effect("rejects filters that cannot match any tasks", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskViewEditorNoDeps, { ...viewEditorProps, view: personView });

    story
      .send(TaskViewEditorMessage.ToggledMemberFilter())
      .send(TaskViewEditorMessage.ToggledVisibility({ name: "includeUnassigned" }))
      .send(TaskViewEditorMessage.SubmittedView())
      .expectNone()
      .check(({ model }) =>
        expect(model.error).toBe("Choose at least one member or include unassigned tasks."),
      )
      .send(TaskViewEditorMessage.PickedMembers({ members: ["ada"] }))
      .send(TaskViewEditorMessage.ToggledPartFilter())
      .send(TaskViewEditorMessage.SubmittedView())
      .expectNone()
      .check(({ model }) => expect(model.error).toBe("Choose at least one part of the day"))
      .send(TaskViewEditorMessage.PickedParts({ parts: ["morning"] }))
      .send(TaskViewEditorMessage.SubmittedView())
      .expectExact(SaveView)
      .resolve(SaveView, personView)
      .emitted(TaskViewEditorEvents.RequestedClose());
  }),
);

it.effect("closes without asking when the view is as it opened", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskViewEditorNoDeps, { ...viewEditorProps, view: personView });

    story
      .send(TaskViewEditorMessage.UpdatedName({ name: "Other" }))
      .send(TaskViewEditorMessage.UpdatedName({ name: personView.name }))
      .send(TaskViewEditorMessage.ToggledMemberFilter())
      .send(TaskViewEditorMessage.ToggledMemberFilter())
      .send(TaskViewEditorMessage.ToggledVisibility({ name: "showSkipped" }))
      .send(TaskViewEditorMessage.ToggledVisibility({ name: "showSkipped" }))
      .send(TaskViewEditorMessage.RequestedCloseDialog())
      .check(({ model }) => expect(model.asking).toBe(false))
      .emitted(TaskViewEditorEvents.RequestedClose());
  }),
);

it.effect("asks before closing once any setting of the view differs", () =>
  Effect.gen(function* () {
    const changes = [
      TaskViewEditorMessage.UpdatedName({ name: "Other" }),
      TaskViewEditorMessage.PickedGrouping({ groupBy: "due" }),
      TaskViewEditorMessage.PickedLayout({ layout: "list" }),
      TaskViewEditorMessage.PickedSort({ sort: "title" }),
      TaskViewEditorMessage.PickedRange({ range: "week" }),
      TaskViewEditorMessage.ToggledSettled(),
      TaskViewEditorMessage.ToggledMemberFilter(),
      TaskViewEditorMessage.ToggledPartFilter(),
      TaskViewEditorMessage.ToggledVisibility({ name: "includeUnassigned" }),
      TaskViewEditorMessage.ToggledVisibility({ name: "showCompleted" }),
      TaskViewEditorMessage.ToggledVisibility({ name: "showSkipped" }),
    ];

    for (const change of changes) {
      const story = yield* Story.make(TaskViewEditorNoDeps, {
        ...viewEditorProps,
        view: personView,
      });

      story
        .send(change)
        .send(TaskViewEditorMessage.RequestedCloseDialog())
        .check(({ model }) => expect(model.asking, change._tag).toBe(true))
        .send(TaskViewEditorMessage.ClickedKeepEditing())
        .check(({ model }) => expect(model.asking).toBe(false))
        .send(TaskViewEditorMessage.RequestedCloseDialog())
        .send(TaskViewEditorMessage.ClickedDiscard())
        .emitted(TaskViewEditorEvents.RequestedClose());
    }
  }),
);

it.effect("never asks on Cancel", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskViewEditorNoDeps, viewEditorProps);

    story
      .send(TaskViewEditorMessage.UpdatedName({ name: "Draft" }))
      .send(TaskViewEditorMessage.ClickedCancel())
      .check(({ model }) => expect(model.asking).toBe(false))
      .emitted(TaskViewEditorEvents.RequestedClose());
  }),
);
