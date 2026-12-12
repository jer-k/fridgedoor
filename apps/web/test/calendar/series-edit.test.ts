import { expect, it } from "@effect/vitest";
import { DateValue, UtcValue, ZonedValue, type TimeValue } from "@fridgedoor/calendar/model";
import { StoredEvent } from "@fridgedoor/domain/calendar";
import { Result } from "effect";
import { draftFromEvent, type EventDraft } from "../../src/calendar/event-draft.ts";
import { seriesScheduleAnchor, type SeriesEditScope } from "../../src/calendar/series-edit.ts";
import { prepareSeriesEdit, seriesOccurrence } from "../../src/calendar/series-edit-validator.ts";

const zone = "America/Los_Angeles";

const timed = (value: string) => ZonedValue.make({ value, timeZone: zone });

const day = (value: string) => DateValue.make({ value });

const uid = "fridgedoor-11112222-1234-4abc-9abc-123456789abc";

const followingUid = "fridgedoor-33334444-1234-4abc-9abc-123456789abc";

const master = {
  uid,
  calendarId: "family",
  title: "Swim lesson",
  start: timed("2026-03-01T09:00:00"),
  end: timed("2026-03-01T10:00:00"),
  rrule: { freq: "WEEKLY" },
} as const;

const split = timed("2026-03-08T09:00:00");

const moved = {
  recurrenceId: split,
  cancelled: false,
  patch: { title: "Makeup lesson", start: timed("2026-03-09T15:00:00") },
};

const cancelled = { recurrenceId: timed("2026-03-15T09:00:00"), cancelled: true };

const stored = StoredEvent.make({
  value: { event: master, overrides: [moved, cancelled] },
  version: "v1",
});

function selection(series: typeof StoredEvent.Type, recurrenceId: TimeValue, timeZone: string) {
  const current = seriesOccurrence(series, recurrenceId, timeZone);

  if (current === undefined) throw new Error("Expected an editable occurrence.");

  return current;
}

function initial(scope: SeriesEditScope, series = stored, recurrenceId = split) {
  if (scope === "this") return draftFromEvent(selection(series, recurrenceId, zone).event, zone);

  const anchor = seriesScheduleAnchor(series, recurrenceId, scope, zone);

  if (anchor === undefined) throw new Error("Expected an editable anchor.");

  return anchor.draft;
}

function prepareAt(
  series: typeof StoredEvent.Type,
  recurrenceId: TimeValue,
  scope: SeriesEditScope,
  draft: EventDraft,
  timeZone: string,
  newUid: string,
) {
  return prepareSeriesEdit(
    series,
    selection(series, recurrenceId, timeZone),
    scope,
    draft,
    timeZone,
    newUid,
  );
}

it("keeps the effective occurrence, original split and master as distinct anchors across DST", () => {
  expect(initial("this")).toMatchObject({
    title: "Makeup lesson",
    startDate: "2026-03-09",
    startTime: "15:00",
    endTime: "16:00",
    repeat: null,
  });
  expect(initial("following")).toMatchObject({
    title: master.title,
    startDate: "2026-03-08",
    startTime: "09:00",
    endTime: "10:00",
    repeat: "WEEKLY",
  });
  expect(initial("all")).toMatchObject({ startDate: "2026-03-01", startTime: "09:00" });
  expect(seriesOccurrence(stored, cancelled.recurrenceId, zone)).toBeUndefined();
  expect(seriesOccurrence(stored, moved.patch.start, zone)).toBeUndefined();

  const edit = Result.getOrThrow(
    prepareAt(
      stored,
      split,
      "this",
      {
        ...initial("this"),
        startTime: "16:00",
        endTime: "17:00",
      },
      zone,
      followingUid,
    ),
  );

  expect(edit).toEqual({
    scope: "this",
    recurrenceId: split,
    patch: { start: timed("2026-03-09T16:00:00"), end: timed("2026-03-09T17:00:00") },
  });
});

it("refuses to replace a moved occurrence when a second exception aliases the original slot", () => {
  const event = {
    ...master,
    start: timed("2026-03-01T02:30:00"),
    end: timed("2026-03-01T03:30:00"),
  };

  const recurrenceId = timed("2026-03-08T02:30:00");
  const alias = { recurrenceId: UtcValue.make({ value: "2026-03-08T10:30:00Z" }), cancelled: true };
  const override = { ...moved, recurrenceId };

  const series = StoredEvent.make({
    value: { event, overrides: [alias, override, cancelled] },
    version: "v1",
  });

  const draft = { ...initial("this", series, recurrenceId), title: "Pool session" };

  expect(
    Result.getFailure(prepareAt(series, recurrenceId, "this", draft, zone, followingUid)),
  ).toEqual(
    expect.objectContaining({
      value: expect.stringContaining("individual edits or cancellations"),
    }),
  );
});

it("preserves prior moved exceptions, the split exception and future cancellations", () => {
  const previous = {
    recurrenceId: master.start,
    cancelled: false,
    patch: { start: timed("2026-03-16T14:00:00") },
  };

  const series = { ...stored, value: { event: master, overrides: [previous, moved, cancelled] } };
  const draft = initial("following", series);
  const renamed = { ...draft, title: "Spring lessons" };
  const later = { ...draft, startTime: "11:00", endTime: "12:00" };

  expect(prepareAt(series, split, "following", renamed, zone, followingUid)).toEqual(
    Result.succeed({
      scope: "following",
      recurrenceId: split,
      patch: { title: renamed.title },
      newUid: followingUid,
    }),
  );
  expect(
    Result.getFailure(prepareAt(series, split, "following", later, zone, followingUid)),
  ).toEqual(
    expect.objectContaining({
      value: expect.stringContaining("individual edits or cancellations"),
    }),
  );
  expect(
    Result.isFailure(
      prepareAt(
        series,
        split,
        "all",
        { ...initial("all", series), repeat: "MONTHLY" },
        zone,
        followingUid,
      ),
    ),
  ).toBe(true);

  const priorOnly = { ...stored, value: { event: master, overrides: [previous] } };

  expect(
    Result.isSuccess(prepareAt(priorOnly, split, "following", later, zone, followingUid)),
  ).toBe(true);
  expect(
    Result.getFailure(
      prepareAt(
        priorOnly,
        split,
        "following",
        { ...draft, startDate: "2026-03-07", endDate: "2026-03-07" },
        zone,
        followingUid,
      ),
    ),
  ).toEqual(
    expect.objectContaining({ value: expect.stringContaining("original occurrence date") }),
  );
});

it.each(["this", "following", "all"] as const)(
  "applies only changed metadata in the %s scope while retaining the original schedule",
  (scope) => {
    const event = { ...master, location: "Main pool", description: "Bring a towel" };
    const exception = { ...moved, patch: { ...moved.patch, location: "Teaching pool" } };
    const series = { ...stored, value: { event, overrides: [exception, cancelled] } };
    const draft = initial(scope, series);

    expect(draft.location).toBe(scope === "this" ? "Teaching pool" : "Main pool");
    expect(draft.description).toBe(event.description);
    expect(prepareAt(series, split, scope, draft, zone, followingUid)).toEqual(
      Result.fail("Change an event detail before saving."),
    );
    expect(prepareAt(series, split, scope, { ...draft, location: "" }, zone, followingUid)).toEqual(
      Result.succeed({
        scope,
        patch: { location: "" },
        ...(scope !== "all" && { recurrenceId: split }),
        ...(scope === "following" && { newUid: followingUid }),
      }),
    );
    expect(
      Result.getOrThrow(
        prepareAt(
          series,
          split,
          scope,
          { ...draft, description: "Masks\n\nBring a towel" },
          zone,
          followingUid,
        ),
      ).patch,
    ).toEqual({ description: "Masks\n\nBring a towel" });
  },
);

it("blocks broader edits that would silently discard an orphaned exception", () => {
  const orphan = { recurrenceId: timed("2026-03-10T09:00:00"), cancelled: true };
  const series = { ...stored, value: { event: master, overrides: [orphan] } };
  const draft = { ...initial("all", series), title: "Updated lessons" };

  expect(Result.isFailure(prepareAt(series, split, "all", draft, zone, followingUid))).toBe(true);
  expect(
    Result.isFailure(
      prepareAt(
        series,
        split,
        "following",
        { ...initial("following", series), title: draft.title },
        zone,
        followingUid,
      ),
    ),
  ).toBe(true);
  expect(
    Result.isSuccess(
      prepareAt(
        series,
        split,
        "this",
        { ...initial("this", series), title: draft.title },
        zone,
        followingUid,
      ),
    ),
  ).toBe(true);
});

it("rejects newly entered times in daylight-saving gaps and folds", () => {
  const first = initial("all");

  for (const [date, startTime, message] of [
    ["2026-03-08", "02:30", /does not exist/],
    ["2026-11-01", "01:30", /occurs twice/],
  ] as const) {
    const result = prepareAt(
      stored,
      split,
      "all",
      {
        ...first,
        startDate: date,
        endDate: date,
        startTime,
        endTime: "04:00",
      },
      zone,
      followingUid,
    );

    expect(Result.getFailure(result)).toEqual(
      expect.objectContaining({ value: expect.stringMatching(message) }),
    );
  }
});

it("keeps the scheduled local start when splitting at a spring-forward occurrence", () => {
  const event = {
    ...master,
    start: timed("2026-03-01T02:30:00"),
    end: timed("2026-03-01T03:30:00"),
  };

  const series = StoredEvent.make({ value: { event, overrides: [] }, version: "v1" });
  const recurrenceId = timed("2026-03-08T02:30:00");
  const following = initial("following", series, recurrenceId);

  expect(initial("this", series, recurrenceId).startTime).toBe("03:30");
  expect(following.startTime).toBe("02:30");
  expect(
    Result.getOrThrow(
      prepareAt(
        series,
        recurrenceId,
        "following",
        { ...following, title: "Spring lessons" },
        zone,
        followingUid,
      ),
    ),
  ).toEqual({
    scope: "following",
    recurrenceId,
    patch: { title: "Spring lessons" },
    newUid: followingUid,
  });
  expect(
    Result.getFailure(
      prepareAt(
        series,
        recurrenceId,
        "following",
        { ...following, startTime: "02:45" },
        zone,
        followingUid,
      ),
    ),
  ).toEqual(expect.objectContaining({ value: expect.stringContaining("does not exist") }));
});

it("edits each simple timed and all-day preset, keeping all-day ends exclusive", () => {
  for (const freq of ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const) {
    for (const allDay of [true, false]) {
      const event = {
        ...master,
        start: allDay ? day("2026-03-01") : master.start,
        end: allDay ? day("2026-03-03") : master.end,
        rrule: { freq },
      };

      const series = StoredEvent.make({ value: { event, overrides: [] }, version: "v1" });
      const anchor = seriesScheduleAnchor(series, event.start, "all", zone);

      expect(anchor?.draft).toMatchObject({ repeat: freq, allDay });

      if (anchor === undefined) throw new Error("Expected a preset series.");

      if (allDay) expect(anchor.draft.endDate).toBe("2026-03-02");

      const draft = { ...anchor.draft, endDate: "2026-03-03" };
      expect(
        Result.getOrThrow(prepareAt(series, event.start, "all", draft, zone, followingUid)),
      ).toEqual({
        scope: "all",
        patch: { end: allDay ? day("2026-03-04") : timed("2026-03-03T10:00:00") },
      });
    }
  }
});
