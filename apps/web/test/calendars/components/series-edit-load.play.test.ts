import { CheckSeriesOccurrence } from "#calendars/queries/check-series-occurrence";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { expect, it } from "@effect/vitest";
import { DateValue, Occurrence, recurrenceKey } from "@fridgedoor/calendar/model";
import { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Deferred, Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { newEventDraft } from "#domain/calendars/event-draft";
import {
  EditActionMessage,
  EditLocalEventActionNoDeps,
  LocalEventEditorEvents,
  LocalEventEditorNoDeps,
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "#calendars/components/event-editor";
import {
  LoadSeriesValidator,
  SeriesValidationUnavailable,
} from "#calendars/services/load-series-validator";
import { CalendarApi } from "#api/services/api";

const timeZone = "UTC";

const calendar = StoredCalendar.make({
  value: { id: "family", name: "Family", colour: "#27634c", timeZone },
  source: "local",
  ownerId: null,
  version: "calendar",
});

const start = DateValue.make({ value: "2026-12-12" });

const end = DateValue.make({ value: "2026-12-13" });

const single = { uid: "supper", calendarId: "family", title: "Supper", start, end };

const repeating = { ...single, uid: "fridgedoor-11112222-1234-4abc-9abc-123456789abc" };

const oneOff = StoredEvent.make({ value: { event: single, overrides: [] }, version: "single-v1" });

const series = StoredEvent.make({
  value: { event: { ...repeating, rrule: { freq: "WEEKLY" } }, overrides: [] },
  version: "series-v1",
});

function listed(event: typeof single) {
  return Occurrence.make({
    event,
    uid: event.uid,
    id: JSON.stringify([event.uid, recurrenceKey(start)]),
    recurrenceId: start,
    overridden: false,
    start,
    end,
  });
}

it.effect("handles a missing recurrence chunk and keeps the one-off action and save usable", () =>
  Effect.gen(function* () {
    let loads = 0;

    const calls: Array<string> = [];
    const calendarPath = "/api/calendars/family";
    const oneOffPath = `${calendarPath}/events/${single.uid}`;
    const seriesPath = `${calendarPath}/events/${repeating.uid}`;

    const http = HttpClient.make((request, url) =>
      Effect.sync(() => {
        const path = url.pathname;
        calls.push(`${request.method} ${path}`);

        const data = path === calendarPath ? calendar : path === oneOffPath ? oneOff : series;

        return HttpClientResponse.fromWeb(request, Response.json(data));
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    const api = CalendarApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

    const writes = Layer.mergeAll(
      SaveLocalEvent.layer,
      SaveRepeatingEvent.layerNoDeps,
      RemoveLocalEvent.layer,
    ).pipe(Layer.provide(api));

    const reads = GetStoredEvent.toLayer(({ uid }) =>
      Effect.succeed(uid === single.uid ? oneOff : series),
    );

    const services = Layer.mergeAll(reads, CheckSeriesOccurrence.layerNoDeps, writes).pipe(
      Layer.provide(
        Layer.succeed(
          LoadSeriesValidator,
          Effect.suspend(() => {
            loads++;

            return Effect.fail(new SeriesValidationUnavailable());
          }),
        ),
      ),
    );

    yield* Effect.gen(function* () {
      const triggerId = "event-trigger";
      const edit = HtmlLocator.role("button", { name: "Edit event" });
      const props = { calendar, timeZone, triggerId };

      const oneOffAction = yield* HtmlPlay.make(EditLocalEventActionNoDeps, {
        ...props,
        occurrence: listed(single),
      });

      yield* oneOffAction.expect(edit).toExist();
      expect(loads).toBe(0);

      const seriesAction = yield* HtmlPlay.make(EditLocalEventActionNoDeps, {
        ...props,
        occurrence: listed(repeating),
      });

      yield* seriesAction
        .expect(HtmlLocator.role("status"))
        .toHaveText(/Couldn’t load repeat editing/);
      yield* seriesAction.expect(edit).toBeAbsent();
      expect(seriesAction.root.emitted).toEqual([]);
      expect(loads).toBe(1);

      const initial = {
        ...newEventDraft(start.value, single.calendarId),
        title: single.title,
        allDay: true,
      };

      const args = {
        draft: { ...initial, title: "New title" },
        uid: repeating.uid,
        version: series.version,
        timeZone,
        recurrenceId: start,
        scope: "this" as const,
      };

      const failure = yield* Effect.flip(SaveRepeatingEvent.make(args).effect);

      expect(failure).toEqual({
        message: "Couldn’t load repeat editing. Your draft is still here.",
      });
      expect(calls).toEqual([`GET ${calendarPath}`, `GET ${seriesPath}`]);

      yield* oneOffAction.click(edit);
      expect(oneOffAction.root.emitted).toMatchObject([{ original: oneOff, initial }]);

      const editor = yield* HtmlPlay.make(LocalEventEditorNoDeps, {
        initial,
        original: oneOff,
        zone: timeZone,
        triggerId,
        calendars: [calendar],
      });

      yield* editor.type(HtmlLocator.role("textbox", { name: "Title" }), "Sunday supper");
      yield* editor.submit(HtmlLocator.role("button", { name: "Save event" }));
      expect(editor.root.emitted).toEqual([LocalEventEditorEvents.Closed()]);
      expect(loads).toBe(2);
      expect(calls).toEqual([
        `GET ${calendarPath}`,
        `GET ${seriesPath}`,
        `GET ${calendarPath}`,
        `GET ${oneOffPath}`,
        `PUT ${oneOffPath}`,
      ]);
    }).pipe(Effect.provide(services));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "ignores an edit press until the stored series and its occurrence check have settled",
  () =>
    Effect.gen(function* () {
      const stored = yield* Deferred.make<typeof series>();
      const checked = yield* Deferred.make<void>();
      const occurrence = listed(repeating);
      const edit = HtmlLocator.role("button", { name: "Edit event" });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(EditLocalEventActionNoDeps, {
          calendar,
          occurrence,
          timeZone,
          triggerId: "series-trigger",
        });

        play.root.send(EditActionMessage.PressedEdit());
        yield* TestHost.settle;
        expect(play.root.emitted).toEqual([]);
        yield* Deferred.succeed(stored, series);
        yield* TestHost.settle;
        play.root.send(EditActionMessage.PressedEdit());
        yield* TestHost.settle;
        expect(play.root.emitted).toEqual([]);
        yield* Deferred.succeed(checked, undefined);
        yield* play.expect(edit).toExist();
        yield* play.click(edit);
        expect(play.root.emitted).toMatchObject([{ original: series, recurrenceId: start }]);
      }).pipe(
        Effect.provide(
          Layer.merge(
            GetStoredEvent.toLayer(() => Deferred.await(stored)),
            CheckSeriesOccurrence.toLayer(() =>
              Effect.as(Deferred.await(checked), { version: series.version, timeZone, occurrence }),
            ),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);
