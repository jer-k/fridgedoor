import { Renderer } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { emptyGrid, foldGrid, gapGrid, groupedGrid } from "./time-grid.cases.ts";
import {
  changeSource,
  gridOf,
  ReadTimeGridScrollTime,
  ScrollTimeGrid,
  TimeGridAxisRef,
  TimeGridDef,
  TimeGridEvents,
  TimeGridMessage,
  TimeGridFrameRef,
  TimeGridColumnRef,
  TimeGridScrollerRef,
  TimeGridTargetRef,
  slotKey,
  timeGridBehavior,
} from "../../src/ui/time-grid-state.ts";
import { TimeGridChange } from "../../src/ui/time-grid-change.ts";
import { TimeGridPointerResult } from "../../src/ui/time-grid-pointer.ts";
import { calendarOccurrenceId } from "../../src/ui/time-grid.ts";
import { dayKey } from "../../src/ui/agenda-state.ts";

const TimeGridStory = TimeGridDef.make({ ...timeGridBehavior, view: (h) => h.div });

describe("TimeGrid update", () => {
  it.effect("keeps a lone appointment visible even when its lane is too narrow", () =>
    Effect.sync(() => {
      const props = { ...groupedGrid, occurrences: groupedGrid.occurrences.slice(0, 1) };
      const [day] = gridOf(props, { [props.startDay]: 0.5 }).days;

      expect(day?.groups).toEqual([]);
      expect(day?.events.map(({ item }) => item.occurrence.id)).toEqual(["market"]);
    }),
  );

  it.effect("recovers keyboard focus after a live update groups or ungroups an event", () =>
    Effect.gen(function* () {
      const day = groupedGrid.startDay;
      const lanes = 1.5;
      const narrow = { [day]: lanes };
      const single = { ...groupedGrid, occurrences: groupedGrid.occurrences.slice(0, 1) };
      const event = gridOf(single, narrow).days[0]?.events[0];
      const group = gridOf(groupedGrid, narrow).days[0]?.groups[0];

      if (event === undefined || group === undefined) throw new Error("Expected the focus targets");

      const s = yield* Story.make(TimeGridStory, single);

      s.send(TimeGridMessage.MeasuredEventLanes({ day, lanes }))
        .send(TimeGridMessage.FocusedTarget({ key: event.key }))
        .props(groupedGrid)
        .send(TimeGridMessage.RemovedFocusedEvent({ day, key: event.key }))
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toMatchObject({
            ref: { key: TimeGridTargetRef.at(group.key).key },
          }),
        )
        .resolve(HtmlCommand.Focus, { found: true })
        .props(single)
        .send(TimeGridMessage.RemovedFocusedEvent({ day, key: group.key }))
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toMatchObject({
            ref: { key: TimeGridTargetRef.at(dayKey(day)).key },
          }),
        )
        .resolve(HtmlCommand.Focus, { found: true });
    }),
  );

  it.effect("discards a dropped proposal after a live version change", () =>
    Effect.gen(function* () {
      const first = gridOf(foldGrid).days[0]?.events[0];

      if (first === undefined) throw new Error("Expected a timed event");

      const id = calendarOccurrenceId(first.item.occurrence);

      const props = {
        ...foldGrid,
        editableOccurrenceIds: [id],
        editableOccurrenceVersions: { [id]: "before" },
      };

      const source = changeSource(props, first.item, first.target);

      if (source === undefined) throw new Error("Expected an editable event");

      const draft = {
        source: source.source,
        change: TimeGridChange.MoveTimed({ day: first.target.day, minutes: 120 }),
        revision: source.revision,
      };

      const story = yield* Story.make(TimeGridStory, props);

      const previewed = TimeGridMessage.TrackedPointer({
        result: TimeGridPointerResult.Previewed({ draft }),
      });

      const dropped = TimeGridMessage.TrackedPointer({
        result: TimeGridPointerResult.Dropped({ draft }),
      });

      story.send(previewed);
      expect(story.model.draft).toEqual(draft);
      story
        .send(dropped)
        .emitted(
          TimeGridEvents.RequestedOccurrenceChange({ source: draft.source, change: draft.change }),
        );
      story
        .send(previewed)
        .props({ ...props, editableOccurrenceVersions: { [id]: "after" } })
        .send(dropped);
      expect(story.model.draft).toBeNull();
    }),
  );

  it.effect(
    "resolves a repeated slot to its earlier instant and a missing slot to the gap end",
    () =>
      Effect.gen(function* () {
        const fold = yield* Story.make(TimeGridStory, foldGrid);
        const gap = yield* Story.make(TimeGridStory, gapGrid);

        fold.send(TimeGridMessage.PressedSlot({ day: foldGrid.startDay, minutes: 90 })).emitted(
          TimeGridEvents.PressedSlot({
            day: foldGrid.startDay,
            minutes: 90,
            instant: "2026-11-01T08:30:00Z",
          }),
        );
        gap.send(TimeGridMessage.PressedSlot({ day: gapGrid.startDay, minutes: 150 })).emitted(
          TimeGridEvents.PressedSlot({
            day: gapGrid.startDay,
            minutes: 150,
            instant: "2026-03-08T10:00:00Z",
          }),
        );
      }),
  );

  it.effect("focuses the same slot in the next column and ignores moves beyond the edge", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TimeGridStory, { ...emptyGrid, dayCount: 3, slotMinutes: 20 });
      const first = slotKey("2026-11-01", 580);
      const second = slotKey("2026-11-02", 580);

      s.send(TimeGridMessage.PressedKey({ key: first, move: "ArrowLeft" }))
        .send(TimeGridMessage.PressedKey({ key: first, move: "ArrowRight" }))
        .check(({ pending }) =>
          expect(pending.map(({ command }) => command.args)).toMatchObject([
            { ref: { key: TimeGridTargetRef.at(second).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true });
    }),
  );

  it.effect(
    "uses the fallback hour on mount and scrolls to a freshly read current time on demand",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(TimeGridStory, { ...foldGrid, scrollToHour: 6.5 });
        const clockKey = JSON.stringify([foldGrid.zone, foldGrid.startDay, 1]);

        s.send(TimeGridMessage.Ticked({ clockKey, now: Date.parse("2026-11-12T18:00:00Z") }))
          .check(({ pending }) =>
            expect(pending[0]?.command.args).toEqual({ minutes: 390, skipWhenFocused: true }),
          )
          .resolve(ScrollTimeGrid, undefined)
          .send(TimeGridMessage.RequestedScrollToNow())
          .resolve(
            ReadTimeGridScrollTime,
            TimeGridMessage.ReadScrollTime({
              clockKey,
              now: Date.parse("2026-11-01T19:10:00Z"),
            }),
          )
          .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ minutes: 670 }))
          .resolve(ScrollTimeGrid, undefined);
      }),
  );

  it.effect("opts into revealing today's column on mount and on demand", () =>
    Effect.gen(function* () {
      const props = { ...emptyGrid, dayCount: 3, scrollToCurrentDay: true };
      const s = yield* Story.make(TimeGridStory, props);
      const clockKey = JSON.stringify([props.zone, props.startDay, props.dayCount]);
      const tomorrow = Date.parse("2026-11-03T18:30:00Z");

      s.send(TimeGridMessage.Ticked({ clockKey, now: Date.parse("2026-11-02T18:15:00Z") }))
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toEqual({
            minutes: 615,
            day: "2026-11-02",
            skipWhenFocused: true,
          }),
        )
        .resolve(ScrollTimeGrid, undefined)
        .send(TimeGridMessage.Ticked({ clockKey, now: tomorrow }))
        .expectNone()
        .send(TimeGridMessage.RequestedScrollToNow())
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({ clockKey, now: tomorrow }),
        )
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toEqual({ minutes: 630, day: "2026-11-03" }),
        )
        .resolve(ScrollTimeGrid, undefined)
        .send(TimeGridMessage.RequestedScrollToNow())
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({ clockKey, now: Date.parse("2026-11-12T18:00:00Z") }),
        )
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ minutes: 420 }))
        .resolve(ScrollTimeGrid, undefined);
    }),
  );
});

it.effect("checks focus again when a queued initial scroll runs", () =>
  Effect.gen(function* () {
    let focus = "slot";

    const scroller = {
      matches: (selector: string) => selector === ":focus-within" && focus === "slot",
      scrollTop: 900,
      clientHeight: 400,
      getBoundingClientRect: () => ({ top: 0, height: 400 }),
    };

    const axis = { getBoundingClientRect: () => ({ top: -scroller.scrollTop, height: 1440 }) };

    const frame = {
      matches: (selector: string) => selector === ":focus-within" && focus !== "outside",
      scrollLeft: 0,
      clientLeft: 0,
      clientWidth: 400,
      scrollWidth: 800,
      getBoundingClientRect: () => ({ left: 0, right: 400 }),
    };

    const column = { getBoundingClientRect: () => ({ left: 450, right: 550 }) };
    const day = "2026-12-28";

    const elements = new Map<string, unknown>([
      [TimeGridFrameRef.key, frame],
      [TimeGridColumnRef.at(day).key, column],
      [TimeGridScrollerRef.key, scroller],
      [TimeGridAxisRef.key, axis],
    ]);

    const refs: Renderer.Refs = {
      lookup: <Node>(ref: Renderer.Ref<Node>) =>
        // SAFETY: Each test element implements the ref type for its key.
        Effect.succeed(Option.fromUndefinedOr(elements.get(ref.key) as Node | undefined)),
    };

    const initial = ScrollTimeGrid.make({ minutes: 420, day, skipWhenFocused: true });

    yield* initial.effect.pipe(Effect.provideService(Renderer.Refs, refs));
    expect(scroller.scrollTop).toBe(900);

    expect(frame.scrollLeft).toBe(0);

    focus = "header";
    yield* initial.effect.pipe(Effect.provideService(Renderer.Refs, refs));
    expect(scroller.scrollTop).toBe(320);
    expect(frame.scrollLeft).toBe(0);

    focus = "outside";
    yield* initial.effect.pipe(Effect.provideService(Renderer.Refs, refs));
    expect(frame.scrollLeft).toBe(150);

    focus = "slot";
    scroller.scrollTop = 900;
    yield* ScrollTimeGrid.make({ minutes: 420 }).effect.pipe(
      Effect.provideService(Renderer.Refs, refs),
    );
    expect(scroller.scrollTop).toBe(320);
  }),
);
