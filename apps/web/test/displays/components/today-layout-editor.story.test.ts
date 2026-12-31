import { expect, it } from "@effect/vitest";
import type { TodayLayout } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Story } from "effect/ui/testing";
import {
  TodayLayoutEditorMessage as Message,
  TodayLayoutEditorNoDeps,
} from "#displays/components/today-layout-editor";
import { defaultLayout } from "./today-layout-editor.cases.ts";

const custom = { ...defaultLayout, version: 2, customized: true };

const hiddenAgenda = defaultLayout.widgets.map((widget) =>
  widget.id === "agenda" ? { ...widget, visible: false } : widget,
);

const opened = (saved: typeof TodayLayout.Type) =>
  Effect.gen(function* () {
    const story = yield* Story.make(TodayLayoutEditorNoDeps, {
      layout: AsyncResult.success(saved),
    });

    story.send(Message.OpenedEditor());

    return story;
  });

it.effect("closes a change that was changed back without asking, and drops the draft", () =>
  Effect.gen(function* () {
    const changedBack = [
      [Message.ToggledWidget({ id: "agenda" }), Message.ToggledWidget({ id: "agenda" })],
      [
        Message.MovedWidget({ id: "weather", step: 1 }),
        Message.MovedWidget({ id: "weather", step: -1 }),
      ],
      [
        Message.PickedSize({ id: "agenda", size: "wide" }),
        Message.PickedSize({ id: "agenda", size: "standard" }),
      ],
    ];

    for (const [change, back] of changedBack) {
      const story = yield* opened(defaultLayout);

      if (change === undefined || back === undefined) throw new Error("Expected two messages");

      story.send(change).send(back).send(Message.ClosedEditor());
      expect(story.model).toMatchObject({ asking: false, open: false, draft: null });
    }
  }),
);

it.effect("asks about each kind of change, and keeps the draft until it is discarded", () =>
  Effect.gen(function* () {
    const changes = [
      Message.ToggledWidget({ id: "agenda" }),
      Message.MovedWidget({ id: "weather", step: 1 }),
      Message.PickedSize({ id: "weather", size: "wide" }),
    ];

    for (const change of changes) {
      const story = yield* opened(defaultLayout);

      story.send(change);
      const { draft } = story.model;

      story.send(Message.ClosedEditor());
      expect(story.model, change._tag).toMatchObject({ asking: true, open: true, draft });
      story.send(Message.ClickedKeepEditing());
      expect(story.model).toMatchObject({ asking: false, open: true, draft });

      story.send(Message.ClosedEditor()).send(Message.ClickedDiscard());
      expect(story.model).toMatchObject({ asking: false, open: false, draft: null });
    }
  }),
);

it.effect("counts a reset as a change only when the saved layout is a custom one", () =>
  Effect.gen(function* () {
    const plain = yield* opened(defaultLayout);

    plain
      .send(Message.ToggledWidget({ id: "agenda" }))
      .send(Message.ClickedRestoreDefaults())
      .send(Message.ClosedEditor());
    expect(plain.model).toMatchObject({ asking: false, open: false });

    const saved = yield* opened(custom);

    saved.send(Message.ClickedRestoreDefaults()).send(Message.ClosedEditor());
    expect(saved.model).toMatchObject({ asking: true, open: true });
  }),
);

it.effect("asks nothing when another display has saved the same widgets", () =>
  Effect.gen(function* () {
    const story = yield* opened(defaultLayout);

    story.send(Message.ToggledWidget({ id: "agenda" }));
    story.props({ layout: AsyncResult.success({ ...custom, widgets: hiddenAgenda }) });
    story.send(Message.ClosedEditor());
    expect(story.model).toMatchObject({ asking: false, open: false, draft: null });
  }),
);

it.effect("puts the question away when an unconfirmed save turns out to be saved", () =>
  Effect.gen(function* () {
    const story = yield* opened(defaultLayout);

    story
      .send(Message.ToggledWidget({ id: "agenda" }))
      .send(Message.FailedSave({ issue: "unconfirmed" }))
      .send(Message.ClosedEditor());
    expect(story.model).toMatchObject({ asking: true, open: true });
    story.send(Message.SavedLayout());
    expect(story.model).toMatchObject({ asking: false, open: true, draft: null, saved: true });
  }),
);
