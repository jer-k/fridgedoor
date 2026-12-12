import { expect, it } from "@effect/vitest";
import { UtcValue, ZonedValue } from "@fridgedoor/calendar/model";
import { Deferred, Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { newEventDraft } from "../../src/calendar/event-draft.ts";
import {
  LocalEventEditorEvents,
  LocalEventEditorNoDeps,
  SaveLocalEvent,
} from "../../src/calendar/event-editor.ts";

const zone = "UTC";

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
      const calls: Array<typeof SaveLocalEvent.args.Type> = [];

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
          calendars: [
            {
              value: { id: "family", name: "Family", colour: "#27634c", timeZone: zone },
              ownerId: null,
              source: "local",
              version: "calendar-version",
            },
          ],
        });

        const dialog = HtmlLocator.role("dialog", { name: "Edit event" });
        const title = HtmlLocator.role("textbox", { name: "Title" });
        const save = HtmlLocator.role("button", { name: "Save event" });
        const cancel = HtmlLocator.role("button", { name: "Cancel" });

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
    const calls: Array<typeof SaveLocalEvent.args.Type> = [];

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
        calendars: [
          {
            value: { id: "family", name: "Family", colour: "#27634c", timeZone: zone },
            ownerId: null,
            source: "local",
            version: "calendar-version",
          },
        ],
      });

      const submit = HtmlLocator.role("button", { name: "Save event" });
      yield* play.submit(submit);
      yield* play.expect(HtmlLocator.role("alert")).toHaveText("Enter an event title.");
      yield* play.type(HtmlLocator.role("textbox", { name: "Title" }), "Soup swap");
      yield* play.submit(submit);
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
