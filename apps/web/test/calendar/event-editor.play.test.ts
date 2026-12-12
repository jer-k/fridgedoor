import { expect, it } from "@effect/vitest";
import { UtcValue, ZonedValue } from "@fridgedoor/calendar/model";
import { Deferred, Effect } from "effect";
import type { Command } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { isAppEventUid, newEventDraft } from "../../src/calendar/event-draft.ts";
import {
  LocalEventEditorEvents,
  LocalEventEditorNoDeps,
  SaveLocalEvent,
} from "../../src/calendar/event-editor.ts";

const zone = "UTC";

const calendars = [
  {
    value: { id: "family", name: "Family", colour: "#27634c", timeZone: zone },
    ownerId: null,
    source: "local",
    version: "calendar-version",
  },
] as const;

const repeat = HtmlLocator.role("combobox", { name: "Repeat" });

const event = {
  uid: "brunch",
  calendarId: "family",
  title: "Brunch",
  start: UtcValue.make({ value: "2026-12-12T09:00:00Z" }),
  end: UtcValue.make({ value: "2026-12-12T10:00:00Z" }),
};

it.effect(
  "keeps the versioned draft and refuses dismissal and duplicate submissions while saving",
  () =>
    Effect.gen(function* () {
      const pending = yield* Deferred.make<void, "conflict">();
      const calls: Array<Command.Definition.Args<typeof SaveLocalEvent>> = [];

      const layer = SaveLocalEvent.toLayer((args) => {
        calls.push(args);

        return Deferred.await(pending);
      });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
          initial: { ...newEventDraft("2026-12-12", "family"), title: event.title },
          original: { value: { event, overrides: [] }, version: "observed" },
          zone,
          triggerId: "event-trigger",
          calendars,
        });

        const dialog = HtmlLocator.role("dialog", { name: "Edit event" });
        const title = HtmlLocator.role("textbox", { name: "Title" });
        const save = HtmlLocator.role("button", { name: "Save event" });
        const cancel = HtmlLocator.role("button", { name: "Cancel" });

        yield* play.expect(repeat).toHaveCount(0);
        yield* play.type(title, "Picnic");
        yield* play.submit(save);
        const saving = HtmlLocator.role("button", { name: "Saving…" });
        yield* play.submit(saving);
        yield* play.expect(cancel).toBeDisabled();
        expect(play.root.emitted).toEqual([]);
        expect(calls).toEqual([{ event: { ...event, title: "Picnic" }, version: "observed" }]);

        yield* Deferred.fail(pending, "conflict");
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/changed on another device/);
        yield* play.expect(title).toHaveValue("Picnic");
        yield* play.expect(save).toBeDisabled();
        yield* play.expect(dialog).toExist();
        yield* play.click(cancel);
        expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("creates one event from a new draft and closes after the write succeeds", () =>
  Effect.gen(function* () {
    const calls: Array<Command.Definition.Args<typeof SaveLocalEvent>> = [];

    const save = SaveLocalEvent.toLayer((args) =>
      Effect.sync(() => {
        calls.push(args);
      }),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: newEventDraft("2026-12-12", "family"),
        original: null,
        zone,
        triggerId: "add-event",
        calendars,
      });

      const submit = HtmlLocator.role("button", { name: "Save event" });
      yield* play.expect(repeat).toHaveValue("");
      yield* play.submit(submit);
      yield* play.expect(HtmlLocator.role("alert")).toHaveText("Enter an event title.");
      yield* play.type(HtmlLocator.role("textbox", { name: "Title" }), "Soup swap");
      yield* play.submit(submit);
      expect(isAppEventUid(calls[0]?.event.uid ?? "")).toBe(true);
      expect(calls).toEqual([
        {
          version: null,
          event: {
            uid: expect.any(String),
            calendarId: "family",
            title: "Soup swap",
            start: ZonedValue.make({ value: "2026-12-12T09:00:00", timeZone: zone }),
            end: ZonedValue.make({ value: "2026-12-12T10:00:00", timeZone: zone }),
          },
        },
      ]);
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(Effect.provide(save));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("updates repeat labels and retries a failed creation with the same UID", () =>
  Effect.gen(function* () {
    const pending = yield* Deferred.make<void, "unavailable">();
    const calls: Array<Command.Definition.Args<typeof SaveLocalEvent>> = [];

    const layer = SaveLocalEvent.toLayer((args) => {
      calls.push(args);

      return calls.length === 1 ? Deferred.await(pending) : Effect.void;
    });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: { ...newEventDraft("2026-12-12", "family"), title: "Soup swap" },
        original: null,
        zone,
        triggerId: "add-event",
        calendars,
      });

      const option = (name: string) => HtmlLocator.role("option", { name });
      const start = HtmlLocator.label("Start date");
      const save = HtmlLocator.role("button", { name: "Save event" });

      yield* play.expect(option("Weekly on Saturday")).toExist();
      yield* play.type(start, "");
      yield* play.expect(option("Weekly")).toExist();
      yield* play.type(start, "2026-12-11");
      yield* play.expect(option("Weekly on Friday")).toExist();
      yield* play.expect(option("Monthly on day 11")).toExist();
      yield* play.expect(option("Yearly on December 11")).toExist();
      yield* play.change(repeat, "DAILY");
      yield* play.change(repeat, "");
      yield* play.expect(repeat).toHaveValue("");
      yield* play.change(repeat, "WEEKLY");
      yield* play.submit(save);

      yield* play.expect(repeat).toBeDisabled();
      yield* play.submit(HtmlLocator.role("button", { name: "Saving…" }));
      expect(calls).toHaveLength(1);

      yield* Deferred.fail(pending, "unavailable");
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Couldn’t confirm the save. Try again.");
      yield* play.expect(repeat).toHaveValue("WEEKLY");
      yield* play.expect(start).toHaveValue("2026-12-11");
      yield* play.change(repeat, "MONTHLY");
      yield* play.submit(save);

      expect(calls).toHaveLength(2);
      const [first, retry] = calls;
      expect(first).toMatchObject({ event: { rrule: { freq: "WEEKLY" } }, version: null });
      expect(retry).toEqual({
        event: { ...first?.event, rrule: { freq: "MONTHLY" } },
        version: null,
      });
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);
