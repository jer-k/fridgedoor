import { CheckSeriesOccurrence } from "#calendars/queries/check-series-occurrence";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { expect, it } from "@effect/vitest";
import {
  DateValue,
  Occurrence,
  recurrenceKey,
  UtcValue,
  ZonedValue,
} from "@fridgedoor/calendar/model";
import { isAppEventUid } from "@fridgedoor/domain/calendar";
import { Deferred, Effect, Layer } from "effect";
import type { Command } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { newEventDraft } from "#domain/calendars/event-draft";
import {
  EditLocalEventActionNoDeps,
  LocalEventEditorEvents,
  LocalEventEditorNoDeps,
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "#calendars/components/event-editor";
import { LoadSeriesValidator } from "#calendars/services/load-series-validator";
import * as validator from "#domain/calendars/series-edit-validator";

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

const noSeriesWrites = SaveRepeatingEvent.toLayer(() => Effect.die("Unexpected series write"));

const noRemovals = RemoveLocalEvent.toLayer(() => Effect.die("Unexpected event removal"));

const event = {
  uid: "brunch",
  calendarId: "family",
  title: "Brunch",
  start: UtcValue.make({ value: "2026-12-12T09:00:00Z" }),
  end: UtcValue.make({ value: "2026-12-12T10:00:00Z" }),
};

type Box = ReturnType<typeof HtmlLocator.role>;

const off = (play: Pick<HtmlPlay.HtmlPlay<unknown, unknown, never>, "expect">, target: Box) =>
  play.expect(target).toBeDisabled();

const pick = (
  play: Pick<HtmlPlay.HtmlPlay<unknown, unknown, never>, "click">,
  box: Box,
  name: string,
) => play.click(box).pipe(Effect.andThen(play.click(HtmlLocator.role("option", { name }))));

it.effect(
  "requires confirmation, blocks duplicate removal and keeps the draft after a conflict",
  () =>
    Effect.gen(function* () {
      const pending = yield* Deferred.make<void, "conflict">();
      const calls: Array<Command.Definition.Args<typeof RemoveLocalEvent>> = [];

      const layers = Layer.mergeAll(
        SaveLocalEvent.toLayer(() => Effect.die("Unexpected one-off write")),
        noSeriesWrites,
        RemoveLocalEvent.toLayer((args) => {
          calls.push(args);

          return Deferred.await(pending);
        }),
      );

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
          initial: { ...newEventDraft("2026-12-12", "family"), title: event.title },
          original: { value: { event, overrides: [] }, version: "observed" },
          zone,
          triggerId: "event-trigger",
          calendars,
        });

        const open = HtmlLocator.role("button", { name: "Delete event" });
        const confirmation = HtmlLocator.role("alertdialog", { name: "Delete this event?" });
        const proceed = HtmlLocator.role("button", { name: "Delete this event" });
        const back = HtmlLocator.role("button", { name: "Back to edit" });
        const title = HtmlLocator.role("textbox", { name: "Title" });

        yield* play.type(title, "Keep my draft");
        yield* play.click(open);
        yield* play.expect(confirmation).toExist();
        expect(calls).toEqual([]);
        yield* play.click(back);
        yield* play.expect(confirmation).toBeAbsent();
        yield* play.expect(title).toHaveValue("Keep my draft");
        yield* play.click(open);
        yield* play.click(proceed);
        yield* off(play, back);
        yield* play.expect(proceed).toHaveAttribute("aria-disabled", "true");
        yield* play.expect(proceed).toHaveAttribute("aria-busy", "true");
        expect(calls).toEqual([
          {
            calendarId: "family",
            uid: "brunch",
            payload: { scope: "one-off", version: "observed" },
          },
        ]);

        yield* Deferred.fail(pending, "conflict");
        yield* play.expect(confirmation).toBeAbsent();
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/changed on another device/);
        yield* play.expect(title).toHaveValue("Keep my draft");
        yield* off(play, open);
        expect(play.root.emitted).toEqual([]);
      }).pipe(Effect.provide(layers));
    }).pipe(Effect.provide(TestHost.layer())),
);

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
        yield* play.expect(save).toHaveAttribute("aria-busy", "true");
        yield* play.expect(HtmlLocator.role("status")).toHaveText("Saving…");
        yield* play.submit(save);
        yield* off(play, cancel);
        expect(play.root.emitted).toEqual([]);
        expect(calls).toEqual([{ event: { ...event, title: "Picnic" }, version: "observed" }]);

        yield* Deferred.fail(pending, "conflict");
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/changed on another device/);
        yield* play.expect(title).toHaveValue("Picnic");
        yield* off(play, save);
        yield* play.expect(dialog).toExist();
        yield* play.click(cancel);
        expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
      }).pipe(Effect.provide(Layer.mergeAll(layer, noSeriesWrites, noRemovals)));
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
      yield* play.expect(repeat).toHaveText("Does not repeat");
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
    }).pipe(Effect.provide(Layer.mergeAll(save, noSeriesWrites, noRemovals)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("never retries an uncertain create on a replacement Google link", () =>
  Effect.gen(function* () {
    const calls: Array<Command.Definition.Args<typeof SaveLocalEvent>> = [];

    const save = SaveLocalEvent.toLayer((args) => {
      calls.push(args);

      return calls.length === 1 ? Effect.fail("unconfirmed" as const) : Effect.void;
    });

    yield* Effect.gen(function* () {
      const props = (googleLinkId: string) => ({
        initial: { ...newEventDraft("2026-12-12", "family"), title: "Pottery class" },
        googleLinkId: "original",
        original: null,
        zone,
        triggerId: "add-google-event",
        calendars: [
          { ...calendars[0], source: "google" as const, googleLinkId, googleWrites: true as const },
        ],
      });

      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, props("original"));
      const retry = HtmlLocator.role("button", { name: "Retry Google save" });
      yield* play.submit(HtmlLocator.role("button", { name: "Save to Google" }));
      yield* play.expect(retry).toExist();
      play.root.setProps(props("replacement"));
      yield* off(play, retry);
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText(/Google save unconfirmed.*You can’t retry this draft.*Check Google Calendar/);
      expect(calls).toHaveLength(1);
      play.root.setProps(props("original"));
      yield* play.submit(retry);
      expect(calls).toEqual([calls[0], calls[0]]);
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(Effect.provide(Layer.mergeAll(save, noSeriesWrites, noRemovals)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("keeps a deletion question open only while the deletion can be tried", () =>
  Effect.gen(function* () {
    const calls: Array<Command.Definition.Args<typeof RemoveLocalEvent>> = [];

    const removals = RemoveLocalEvent.toLayer((args) => {
      calls.push(args);

      return Effect.fail("unavailable" as const);
    });

    yield* Effect.gen(function* () {
      const props = (googleLinkId: string) => ({
        initial: { ...newEventDraft("2026-12-12", "family"), title: event.title },
        googleLinkId: "original",
        original: { value: { event, overrides: [] }, version: "observed" },
        zone,
        triggerId: "event-trigger",
        calendars: [
          { ...calendars[0], source: "google" as const, googleLinkId, googleWrites: true as const },
        ],
      });

      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, props("original"));
      const question = HtmlLocator.role("alertdialog", { name: "Delete from Google?" });

      const confirm = Locator.inside(
        question,
        HtmlLocator.role("button", { name: "Delete from Google" }),
      );

      yield* play.click(HtmlLocator.role("button", { name: "Delete from Google" }));
      yield* play.click(confirm);
      yield* play
        .expect(Locator.inside(question, HtmlLocator.role("alert")))
        .toHaveText(/Couldn’t confirm the removal/);
      expect(calls).toHaveLength(1);

      play.root.setProps(props("replacement"));
      yield* play.expect(question).toBeAbsent();
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("This calendar is no longer available for editing.");
      expect(calls).toHaveLength(1);
      yield* play.click(HtmlLocator.role("button", { name: "Cancel" }));
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          removals,
          noSeriesWrites,
          SaveLocalEvent.toLayer(() => Effect.die("Unexpected one-off write")),
        ),
      ),
    );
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
      const location = HtmlLocator.role("textbox", { name: "Location" });
      const notes = HtmlLocator.role("textbox", { name: "Notes" });

      yield* play.click(repeat);
      yield* play.expect(option("Weekly on Saturday")).toExist();
      yield* play.focus(start);
      yield* play.type(start, "");
      yield* play.blur(start);
      yield* play.expect(option("Weekly")).toExist();
      yield* play.focus(start);
      yield* play.type(start, "2026-12-11");
      yield* play.blur(start);
      yield* play.expect(option("Weekly on Friday")).toExist();
      yield* play.expect(option("Monthly on day 11")).toExist();
      yield* play.expect(option("Yearly on December 11")).toExist();
      yield* play.click(option("Daily"));
      yield* pick(play, repeat, "Does not repeat");
      yield* play.expect(repeat).toHaveText("Does not repeat");
      yield* pick(play, repeat, "Weekly on Friday");
      yield* play.type(location, "Community room");
      yield* play.type(notes, "Bring bowls\n\nLabel allergens");
      yield* play.submit(save);

      yield* play.expect(repeat).toBeDisabled();
      yield* play.submit(save);
      expect(calls).toHaveLength(1);

      yield* Deferred.fail(pending, "unavailable");
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Couldn’t confirm the save. Try again.");
      yield* play.expect(repeat).toHaveText("Weekly on Friday");
      yield* play.expect(start).toHaveValue("12/11/2026");
      yield* play.expect(location).toHaveValue("Community room");
      yield* play.expect(notes).toHaveValue("Bring bowls\n\nLabel allergens");
      yield* pick(play, repeat, "Monthly on day 11");
      yield* play.submit(save);

      expect(calls).toHaveLength(2);
      const [first, retry] = calls;
      expect(first).toMatchObject({
        event: {
          rrule: { freq: "WEEKLY" },
          location: "Community room",
          description: "Bring bowls\n\nLabel allergens",
        },
        version: null,
      });
      expect(retry).toEqual({
        event: { ...first?.event, rrule: { freq: "MONTHLY" } },
        version: null,
      });
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(Effect.provide(Layer.mergeAll(layer, noSeriesWrites, noRemovals)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "requires a scope and retains each draft and the pinned selection through a conflict",
  () =>
    Effect.gen(function* () {
      const master = {
        ...event,
        uid: "fridgedoor-11112222-1234-4abc-9abc-123456789abc",
        location: "Kitchen",
        description: "Bring coffee\nSet the table",
        start: DateValue.make({ value: "2026-12-05" }),
        end: DateValue.make({ value: "2026-12-06" }),
        rrule: { freq: "WEEKLY" },
      } as const;

      const recurrenceId = DateValue.make({ value: "2026-12-12" });

      const original = {
        value: {
          event: master,
          overrides: [
            {
              recurrenceId,
              cancelled: false,
              patch: { title: "Special brunch", start: DateValue.make({ value: "2026-12-13" }) },
            },
          ],
        },
        version: "series-observed",
      };

      const initial = {
        ...newEventDraft("2026-12-13", "family"),
        title: "Special brunch",
        location: "Patio",
        description: master.description,
        allDay: true,
      };

      const pending = yield* Deferred.make<void, "conflict">();
      const calls: Array<Command.Definition.Args<typeof SaveRepeatingEvent>> = [];

      const layer = Layer.merge(
        SaveLocalEvent.toLayer(() => Effect.die("Unexpected one-off write")),
        SaveRepeatingEvent.toLayer((args) => {
          calls.push(args);

          return Deferred.await(pending);
        }),
      );

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
          initial,
          original,
          recurrenceId,
          zone,
          triggerId: "event-trigger",
          calendars,
        });

        const scope = HtmlLocator.role("combobox", { name: "Apply changes to" });
        const title = HtmlLocator.role("textbox", { name: "Title" });
        const location = HtmlLocator.role("textbox", { name: "Location" });
        const notes = HtmlLocator.role("textbox", { name: "Notes" });
        const save = HtmlLocator.role("button", { name: "Save event" });
        const start = HtmlLocator.label("Start date");

        yield* play.expect(scope).toHaveText("Choose which events to edit");
        yield* off(play, save);
        yield* play.submit(save);
        expect(calls).toEqual([]);

        yield* pick(play, scope, "This event");
        yield* play.expect(title).toHaveValue("Special brunch");
        yield* play.expect(start).toHaveValue("12/13/2026");
        yield* play.expect(repeat).toHaveCount(0);
        yield* play.expect(location).toHaveValue("Patio");
        yield* play.type(title, "My makeup plan");
        yield* play.type(notes, "Bring coffee\n\nBring chairs");
        yield* pick(play, scope, "This and following");
        yield* play.expect(title).toHaveValue(master.title);
        yield* play.expect(start).toHaveValue("12/12/2026");
        yield* play.expect(repeat).toHaveText(/^Weekly on /);
        yield* play.expect(location).toHaveValue("Kitchen");
        yield* play.expect(notes).toHaveValue(master.description);
        yield* play.type(location, "Garden");
        yield* play.expect(Locator.text("Earlier occurrences become read-only")).toExist();
        yield* pick(play, scope, "All events");
        yield* play.expect(start).toHaveValue("12/05/2026");
        yield* play.expect(location).toHaveValue("Kitchen");
        yield* pick(play, scope, "This and following");
        yield* play.expect(location).toHaveValue("Garden");
        yield* pick(play, scope, "This event");
        yield* play.expect(title).toHaveValue("My makeup plan");
        yield* play.expect(notes).toHaveValue("Bring coffee\n\nBring chairs");
        yield* play.submit(save);
        yield* play.submit(save);
        expect(calls).toEqual([
          {
            uid: master.uid,
            version: "series-observed",
            scope: "this",
            recurrenceId,
            timeZone: zone,
            draft: {
              ...initial,
              title: "My makeup plan",
              description: "Bring coffee\n\nBring chairs",
            },
          },
        ]);

        yield* Deferred.fail(pending, "conflict");
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/changed on another device/);
        yield* play.expect(title).toHaveValue("My makeup plan");
        yield* play.expect(notes).toHaveValue("Bring coffee\n\nBring chairs");
        yield* play.expect(scope).toHaveText("This event");
        yield* play.expect(scope).toBeDisabled();
        yield* off(play, save);
        expect(play.root.emitted).toEqual([]);
      }).pipe(Effect.provide(Layer.merge(layer, noRemovals)));
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("omits the split warning when editing this and following from the first occurrence", () =>
  Effect.gen(function* () {
    const master = { ...event, rrule: { freq: "WEEKLY" } } as const;
    const calls: Array<Command.Definition.Args<typeof SaveRepeatingEvent>> = [];

    const save = SaveRepeatingEvent.toLayer((args) =>
      Effect.sync(() => {
        calls.push(args);
      }),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: { ...newEventDraft("2026-12-12", "family"), title: event.title },
        original: { value: { event: master, overrides: [] }, version: "observed" },
        recurrenceId: master.start,
        zone,
        triggerId: "event-trigger",
        calendars,
      });

      yield* pick(
        play,
        HtmlLocator.role("combobox", { name: "Apply changes to" }),
        "This and following",
      );
      yield* play.expect(Locator.text("From the originally scheduled occurrence")).toExist();
      yield* play.expect(Locator.text("Earlier occurrences become read-only")).toBeAbsent();
      yield* play.type(HtmlLocator.role("textbox", { name: "Title" }), "Family brunch");
      yield* play.submit(HtmlLocator.role("button", { name: "Save event" }));

      expect(calls).toMatchObject([
        { scope: "following", uid: event.uid, recurrenceId: master.start, version: "observed" },
      ]);
      expect(play.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          save,
          noRemovals,
          SaveLocalEvent.toLayer(() => Effect.die("Unexpected one-off write")),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("offers editing only when the listed instance matches the stored moved occurrence", () =>
  Effect.gen(function* () {
    const uid = "fridgedoor-11112222-1234-4abc-9abc-123456789abc";
    const first = DateValue.make({ value: "2026-12-05" });
    const recurrenceId = DateValue.make({ value: "2026-12-12" });
    const start = DateValue.make({ value: "2026-12-13" });
    const end = DateValue.make({ value: "2026-12-14" });
    const title = "Moved brunch";
    const event = { uid, calendarId: "family", start: first, title: "Brunch" };

    const original = {
      value: {
        event: { ...event, rrule: { freq: "WEEKLY" } as const },
        overrides: [{ recurrenceId, cancelled: false, patch: { title, start } }],
      },
      version: "current-revision",
    };

    const listed = Occurrence.make({
      event: { ...event, title, start, end },
      uid,
      id: JSON.stringify([uid, recurrenceKey(recurrenceId)]),
      recurrenceId,
      overridden: true,
      start,
      end,
    });

    const props = { calendar: calendars[0], timeZone: zone, triggerId: "event-trigger" };
    const edit = HtmlLocator.role("button", { name: "Edit event" });

    const reads = Layer.merge(
      GetStoredEvent.toLayer(() => Effect.succeed(original)),
      CheckSeriesOccurrence.layerNoDeps.pipe(
        Layer.provide(Layer.succeed(LoadSeriesValidator, Effect.succeed(validator))),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(EditLocalEventActionNoDeps, {
        ...props,
        occurrence: listed,
      });

      yield* play.expect(edit).toExist();
      play.root.setProps({
        ...props,
        occurrence: { ...listed, event: { ...listed.event, title: "Stale title" } },
      });
      yield* play.expect(edit).toBeAbsent();

      play.root.setProps({ ...props, occurrence: listed });
      yield* play.click(edit);
      expect(play.root.emitted).toMatchObject([
        {
          original,
          recurrenceId,
          initial: { title, startDate: start.value },
        },
      ]);
    }).pipe(Effect.provide(reads));
  }).pipe(Effect.provide(TestHost.layer())),
);

const close = HtmlLocator.role("button", { name: "Close" });

const asked = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

const keep = HtmlLocator.role("button", { name: "Keep editing" });

const discard = HtmlLocator.role("button", { name: "Discard" });

const noWrites = Layer.mergeAll(
  SaveLocalEvent.toLayer(() => Effect.die("Unexpected one-off write")),
  noSeriesWrites,
  noRemovals,
);

const closed = LocalEventEditorEvents.Closed();

it.effect("asks about a change under any scope, and about nothing a scope fills in", () =>
  Effect.gen(function* () {
    const master = { ...event, rrule: { freq: "WEEKLY" } } as const;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: { ...newEventDraft("2026-12-19", "family"), title: event.title },
        original: { value: { event: master, overrides: [] }, version: "observed" },
        recurrenceId: UtcValue.make({ value: "2026-12-19T09:00:00Z" }),
        zone,
        triggerId: "event-trigger",
        calendars,
      });

      const scope = HtmlLocator.role("combobox", { name: "Apply changes to" });
      const title = HtmlLocator.role("textbox", { name: "Title" });

      yield* play.click(close);
      yield* pick(play, scope, "All events");
      yield* play.click(close);
      yield* pick(play, scope, "This event");
      yield* play.click(close);
      expect(play.root.emitted).toEqual([closed, closed, closed]);

      yield* play.type(title, "Picnic");
      yield* pick(play, scope, "All events");
      yield* play.click(close);
      yield* play.expect(asked).toExist();
      yield* play.expect(Locator.text("You’ll lose what you changed.")).toExist();
      yield* play.click(keep);
      yield* play.expect(asked).toBeAbsent();
      yield* play.expect(scope).toHaveText("All events");

      yield* pick(play, scope, "This event");
      yield* play.expect(title).toHaveValue("Picnic");
      yield* play.type(title, event.title);
      yield* play.click(close);
      yield* play.expect(asked).toBeAbsent();
      expect(play.root.emitted).toEqual([closed, closed, closed, closed]);

      yield* play.type(title, "Picnic");
      yield* play.click(close);
      yield* play.click(discard);
      expect(play.root.emitted).toHaveLength(5);
    }).pipe(Effect.provide(noWrites));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("asks about a new event's text and calendar, and never on Cancel", () =>
  Effect.gen(function* () {
    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: newEventDraft("2026-12-12", "family"),
        original: null,
        zone,
        triggerId: "add-event",
        calendars: [
          ...calendars,
          { ...calendars[0], value: { ...calendars[0].value, id: "school", name: "School" } },
        ],
      });

      const calendar = HtmlLocator.role("combobox", { name: "Calendar" });
      const title = HtmlLocator.role("textbox", { name: "Title" });

      yield* play.click(close);
      yield* play.type(title, "D");
      yield* play.type(title, "");
      yield* play.click(close);
      expect(play.root.emitted).toEqual([closed, closed]);

      yield* pick(play, calendar, "School");
      yield* play.click(close);
      yield* play.expect(asked).toExist();
      yield* play.click(keep);
      yield* play.click(HtmlLocator.role("button", { name: "Cancel" }));
      yield* play.expect(asked).toBeAbsent();
      expect(play.root.emitted).toEqual([closed, closed, closed]);
    }).pipe(Effect.provide(noWrites));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("warns that an unconfirmed Google save can't be retried after closing", () =>
  Effect.gen(function* () {
    const save = SaveLocalEvent.toLayer(() => Effect.fail("unconfirmed" as const));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial: { ...newEventDraft("2026-12-12", "family"), title: "Pottery class" },
        googleLinkId: "link",
        original: null,
        zone,
        triggerId: "add-google-event",
        calendars: [
          { ...calendars[0], source: "google", googleLinkId: "link", googleWrites: true },
        ],
      });

      yield* play.submit(HtmlLocator.role("button", { name: "Save to Google" }));
      yield* play.click(close);
      yield* play
        .expect(
          Locator.text(
            "Your changes may already be saved. You won’t be able to retry after closing.",
          ),
        )
        .toExist();
      yield* play.expect(Locator.text("You’ll lose what you changed.")).toBeAbsent();
      yield* play.click(keep);
      yield* play.expect(HtmlLocator.role("button", { name: "Retry Google save" })).toExist();
      expect(play.root.emitted).toEqual([]);
      yield* play.click(HtmlLocator.role("button", { name: "Cancel" }));
      expect(play.root.emitted).toEqual([closed]);
    }).pipe(Effect.provide(Layer.mergeAll(save, noSeriesWrites, noRemovals)));
  }).pipe(Effect.provide(TestHost.layer())),
);
