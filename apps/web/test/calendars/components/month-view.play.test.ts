import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { GetEventReminderException } from "#reminders/queries/get-event-reminder-exception";
import { SaveException } from "#calendars/components/event-reminder-exception-editor";
import { HouseholdChanges } from "#household-changes/services/household-changes";
// @vitest-environment happy-dom
import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { GetDeparturePreparation } from "#calendars/queries/get-departure-preparation";
import { ListPreparationChoices } from "#calendars/queries/list-preparation-choices";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { GetEventTravel } from "#calendars/queries/get-event-travel";
import { assert, expect, it } from "@effect/vitest";
import type { Occurrence } from "@fridgedoor/calendar/model";
import type { OccurrenceQuery } from "@fridgedoor/domain/calendar";
import { PreparationUnavailable } from "@fridgedoor/domain/departure-preparation";
import { Deferred, Effect, Layer, Stream } from "effect";
import { Component } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { vi } from "vitest";
import {
  ChangeEventPreparation,
  RefreshEventPreparation,
} from "#calendars/components/event-preparation-editor";
import { RefreshEventTravel, SaveEventTravel } from "#calendars/components/event-travel-editor";
import {
  MonthViewEvents,
  MonthViewMessage,
  MonthViewNoDeps as EditableMonthViewNoDeps,
  type MonthViewProps,
} from "#calendars/components/month-view";
import { household } from "../../tasks/components/board-fixtures.ts";
import { allDay, timed } from "../../today/components/today-fixtures.ts";

const MonthViewNoDeps = EditableMonthViewNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListTaskOccurrences.toLayer(() => Effect.die("Unexpected chore read")),
      GetStoredEvent.toLayer(() => Effect.fail(new CalendarReadFailed())),
      GetDeparturePreparation.toLayer(() =>
        Effect.succeed(PreparationUnavailable.make({ reason: "noTravel" })),
      ),
      ListPreparationChoices.toLayer(() => Effect.die("Unexpected preparation choices read")),
      ChangeEventPreparation.toLayer(() => Effect.die("Unexpected preparation change")),
      SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
      RefreshEventPreparation.layer,
      GetEventTravel.toLayer(() => Effect.fail(new CalendarReadFailed())),
      RefreshEventTravel.layer,
      GetEventReminderException.toLayer(() => Effect.fail(new CalendarReadFailed())),
      SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
      Layer.succeed(HouseholdChanges, Stream.empty),
      SaveEventTravel.toLayer(() => Effect.die("Unexpected travel write")),
    ),
  ),
);

type Query = typeof OccurrenceQuery.Type;

const date = "2026-03-31";

const timeZone = "America/Los_Angeles";

const locale = "en-GB";

const props: typeof MonthViewProps.Type = {
  date,
  now: "2026-03-16T17:00:00Z",
  timeZone,
  locale,
  members: household,
  calendars: [
    {
      value: { id: "family", name: "Family calendar", colour: "#27634c", timeZone },
      ownerId: "ada",
      source: "local",
      version: "1",
    },
    {
      value: { id: "pool", name: "Pool calendar", colour: "#6961bd", timeZone },
      ownerId: "max",
      source: "local",
      version: "1",
    },
  ],
};

const dateLabel = (day: string) =>
  new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    timeZone: "UTC",
    dateStyle: "full",
  }).format(Date.parse(day));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

const pager = HtmlLocator.role("region", { name: "Month calendar" });

const agendaDate = (date: string) => MonthViewEvents.RequestedDateAgenda({ date });

it.effect(
  "queries the full Gregorian grid in local time across DST and opens day and overflow Agenda",
  () => {
    const calls: Array<Query> = [];
    const lateFebruary = allDay("Library sale", "2026-02-23", "2026-02-24");
    const earlyApril = allDay("School fair", "2026-04-05", "2026-04-06");

    const busy = ["Book club", "Dentist", "Grocery pickup"].map((name) =>
      allDay(name, "2026-03-16", "2026-03-17"),
    );

    const layer = ListEventOccurrences.toLayer((query) =>
      Effect.sync(() => {
        calls.push(query);

        return [lateFebruary, earlyApril, ...busy];
      }),
    );

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MonthViewNoDeps, props);
      const overflow = button(`+1 more event, ${dateLabel("2026-03-16")}`);

      yield* play.expect(button(/^Library sale,/)).toExist();
      yield* play.expect(button(/^School fair,/)).toExist();
      yield* play.expect(button(/^Grocery pickup,/)).toBeAbsent();
      yield* play.expect(Locator.attr("data-offset", "-1")).toHaveAttribute("inert", "");
      yield* play.expect(Locator.attr("data-offset", "1")).toHaveAttribute("inert", "");
      yield* play.expect(overflow).toHaveText("+1 more");
      yield* play.click(overflow);
      yield* play.click(button(`${dateLabel("2026-04-05")}, 1 event`));

      expect(play.root.emitted).toEqual([agendaDate("2026-03-16"), agendaDate("2026-04-05")]);
      play.root.setProps({ ...props, date: "2026-03-30", now: "2026-03-17T17:00:00Z" });
      yield* play.expect(button(dateLabel("2026-03-30"))).toHaveAttribute("data-selected", "");
      expect(calls).toEqual([
        { from: "2026-02-23T08:00:00Z", to: "2026-04-06T07:00:00Z", timeZone },
      ]);
    }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
  },
);

it.effect("clamps query bounds and pager navigation at the supported dates", () => {
  const calls: Array<Query> = [];

  const layer = ListEventOccurrences.toLayer((query) =>
    Effect.sync(() => {
      calls.push(query);

      return [];
    }),
  );

  return Effect.gen(function* () {
    const utcProps = { ...props, timeZone: "UTC" };
    const play = yield* HtmlPlay.make(MonthViewNoDeps, { ...utcProps, date: "0001-01-01" });

    yield* play.expect(pager).toHaveAttribute("data-at-start", "");
    yield* play.keydown(pager, "PageUp");
    expect(play.root.emitted).toEqual([]);
    play.root.setProps({ ...utcProps, date: "9998-12-31" });
    yield* play.expect(pager).toHaveAttribute("data-at-end", "");
    yield* play.expect(button(dateLabel("9999-01-01"))).toBeDisabled();
    yield* play.keydown(pager, "PageDown");
    expect(play.root.emitted).toEqual([]);

    expect(calls).toEqual([
      { from: "0001-01-01T00:00:00Z", to: "0001-02-05T00:00:00Z", timeZone: "UTC" },
      { from: "9998-11-30T00:00:00Z", to: "9999-01-01T00:00:00Z", timeZone: "UTC" },
    ]);
  }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
});

it.effect(
  "includes the preceding date's repeated time when the query ends at a midnight fold",
  () => {
    const late = timed("Late showing", "2009-11-01T03:00:00Z", "2009-11-01T03:10:00Z");

    const layer = ListEventOccurrences.toLayer(({ to }) => {
      expect(to).toBe("2009-11-01T03:30:00Z");

      return Effect.succeed([late]);
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MonthViewNoDeps, {
        ...props,
        date: "2009-10-31",
        locale: "en-US",
        timeZone: "America/St_Johns",
      });

      yield* play.expect(button(/^Late showing, .*Saturday, October 31, 2009$/)).toExist();
    }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
  },
);

it.effect("drops old member results, closes their details and filters by current ownership", () =>
  Effect.gen(function* () {
    const delayed = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const calls: Array<ReadonlyArray<string> | undefined> = [];
    const visit = allDay("Library visit", "2026-03-03", "2026-03-04");
    const swim = timed("Swim lesson", "2026-03-04T18:00:00Z", "2026-03-04T18:30:00Z", "pool");

    const layer = ListEventOccurrences.toLayer(({ members }) => {
      calls.push(members);

      return members?.[0] === "ada" ? Deferred.await(delayed) : Effect.succeed([visit, swim]);
    });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MonthViewNoDeps, props);
      const library = button(/^Library visit,/);
      const pool = button(/^Swim lesson,/);
      const dialog = HtmlLocator.role("dialog", { name: "Library visit" });

      yield* play.click(library);
      yield* play.expect(dialog).toExist();
      play.root.setProps({ ...props, member: "ada" });
      yield* play.expect(Locator.text("Loading events…")).toExist();
      yield* play.expect(button(dateLabel("2026-03-03"))).toExist();
      yield* play.expect(button(`${dateLabel("2026-03-03")}, 1 event`)).toBeAbsent();
      yield* play.expect(Locator.className("fd-month-grid-date-count")).toBeAbsent();
      yield* play.expect(Locator.text("Events per day")).toBeAbsent();
      yield* play.expect(library).toBeAbsent();
      yield* play.expect(dialog).toBeAbsent();

      play.root.setProps({ ...props, member: "max" });
      yield* play.expect(pool).toExist();
      yield* Deferred.succeed(delayed, [visit]);
      yield* play.expect(library).toBeAbsent();
      expect(calls).toEqual([undefined, ["ada"], ["max"]]);
      play.root.setProps(props);
      yield* play.expect(library).toExist();
      yield* play.expect(dialog).toBeAbsent();
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("can retry a failed occurrence read while the date grid remains usable", () => {
  let calls = 0;
  const event = allDay("Library visit", "2026-03-03", "2026-03-04");

  const layer = ListEventOccurrences.toLayer(() =>
    ++calls === 1 ? Effect.fail(new CalendarReadFailed()) : Effect.succeed([event]),
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(MonthViewNoDeps, props);

    yield* play
      .expect(HtmlLocator.role("alert"))
      .toHaveText("Couldn’t load events for this month.");
    yield* play.click(button(dateLabel("2026-03-03")));
    expect(play.root.emitted).toEqual([agendaDate("2026-03-03")]);
    yield* play.click(button("Try again"));
    yield* play.expect(button(/^Library visit,/)).toExist();
    yield* play.expect(button(`${dateLabel("2026-03-03")}, 1 event`)).toExist();
    yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
    expect(calls).toBe(2);
  }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
});

const mountPoint = Effect.gen(function* () {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  return container;
});

const press = (target: HTMLElement, key: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

it.effect("keeps focus across accepted grid page requests and a read-only event dialog", () =>
  Effect.gen(function* () {
    const container = yield* mountPoint;
    const event = timed("Morning swim", "2026-04-30T17:00:00Z", "2026-04-30T17:30:00Z", "pool");

    const Month = MonthViewNoDeps.pipe(
      Component.provide(ListEventOccurrences.toLayer(() => Effect.succeed([event]))),
    );

    const dates: Array<string> = [];

    const root = yield* BrowserHost.mountEffect(Month, props, container, {
      head: false,
      onEmit: (event) => {
        if (MonthViewEvents.guards.RequestedMonthDate(event)) dates.push(event.date);
      },
    });

    const march = HtmlLocator.getByRole(container, "button", { name: dateLabel(date) });

    march.focus();
    press(march, "PageDown");
    yield* Effect.promise(() => expect.poll(() => dates).toEqual(["2026-04-30"]));
    expect(document.activeElement).toBe(march);
    root.setProps({ ...props, date: "2026-04-30" });

    const aprilLabel = `${dateLabel("2026-04-30")}, 1 event`;
    yield* Effect.promise(() =>
      expect.poll(() => document.activeElement?.getAttribute("aria-label")).toBe(aprilLabel),
    );
    const april = HtmlLocator.getByRole(container, "button", { name: aprilLabel });
    expect(april.tabIndex).toBe(0);

    const eventButton = HtmlLocator.getByRole(container, "button", { name: /^Morning swim,/ });
    const rect = new DOMRect(0, 0, 44, 44);

    const eventLayout = vi
      .spyOn(eventButton, "getClientRects")
      .mockReturnValue(
        Object.assign([rect], { item: (index: number) => (index === 0 ? rect : null) }),
      );

    yield* Effect.addFinalizer(() => Effect.sync(() => eventLayout.mockRestore()));
    expect(eventButton.getAttribute("aria-haspopup")).toBe("dialog");
    eventButton.click();
    yield* Effect.promise(() =>
      expect
        .poll(() => HtmlLocator.queryAllByRole(document, "dialog", { name: "Morning swim" }))
        .toHaveLength(1),
    );
    const dialog = HtmlLocator.getByRole(document, "dialog", { name: "Morning swim" });
    expect(dialog.textContent).toContain("Max");
    expect(dialog.textContent).toContain("Pool calendar");
    const title = HtmlLocator.getByRole(dialog, "heading", { name: "Morning swim" });
    yield* Effect.promise(() => expect.poll(() => document.activeElement === title).toBe(true));
    HtmlLocator.getByRole(dialog, "button", { name: "Close" }).click();
    yield* Effect.promise(() =>
      expect.poll(() => document.activeElement === eventButton).toBe(true),
    );

    april.focus();
    press(april, "PageUp");
    yield* Effect.promise(() => expect.poll(() => dates).toEqual(["2026-04-30", "2026-03-30"]));
    root.setProps({ ...props, date: "2026-03-30" });
    yield* Effect.promise(() =>
      expect
        .poll(() => document.activeElement?.getAttribute("aria-label"))
        .toBe(dateLabel("2026-03-30")),
    );
    const current = HtmlLocator.getByRole(container, "button", { name: dateLabel("2026-03-30") });
    const outside = document.createElement("button");
    document.body.append(outside);
    yield* Effect.addFinalizer(() => Effect.sync(() => outside.remove()));
    press(current, "PageDown");
    yield* Effect.promise(() => expect.poll(() => dates).toHaveLength(3));
    outside.focus();
    root.setProps({ ...props, date: "2026-04-30" });
    yield* Effect.promise(() =>
      expect
        .poll(() => HtmlLocator.queryAllByRole(container, "grid", { name: "April 2026" }))
        .toHaveLength(1),
    );
    expect(document.activeElement === outside).toBe(true);
  }),
);

it.effect("requests a month on touch swipe and leaves the parent in control", () =>
  Effect.gen(function* () {
    const container = yield* mountPoint;
    const observe = vi.spyOn(window.ResizeObserver.prototype, "observe");
    const width = vi.spyOn(window.HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        observe.mockRestore();
        width.mockRestore();
      }),
    );

    const Month = MonthViewNoDeps.pipe(
      Component.provide(ListEventOccurrences.toLayer(() => Effect.succeed([]))),
    );

    const dates: Array<string> = [];

    const root = yield* BrowserHost.mountEffect(Month, props, container, {
      head: false,
      onEmit: (event) => {
        if (MonthViewEvents.guards.RequestedMonthDate(event)) dates.push(event.date);
      },
    });

    yield* Effect.promise(() => expect.poll(() => observe.mock.calls.length).toBe(1));
    const viewport = container.querySelector("[data-pager-viewport]");
    assert.isNotNull(viewport);

    const pointer = (type: string, clientX: number) =>
      viewport.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX,
          clientY: 100,
          bubbles: true,
          cancelable: true,
        }),
      );

    pointer("pointerdown", 500);
    pointer("pointermove", 120);
    pointer("pointerup", 120);
    yield* Effect.promise(() => expect.poll(() => dates).toEqual(["2026-04-30"]));
    expect(HtmlLocator.getByRole(container, "grid", { name: "March 2026" })).toBeDefined();
    root.setProps({ ...props, date: "2026-04-30" });
    yield* Effect.promise(() =>
      expect
        .poll(() => HtmlLocator.queryAllByRole(container, "grid", { name: "April 2026" }))
        .toHaveLength(1),
    );
  }),
);

it.effect("keeps confirmed totals during a background Month refresh", () =>
  Effect.gen(function* () {
    const refreshed = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const visit = allDay("Library visit", "2026-03-03", "2026-03-04");
    let reads = 0;

    const layer = ListEventOccurrences.toLayer(() =>
      ++reads === 1 ? Effect.succeed([visit]) : Deferred.await(refreshed),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MonthViewNoDeps, props);
      const total = button(`${dateLabel("2026-03-03")}, 1 event`);
      yield* play.expect(total).toExist();
      play.root.send(MonthViewMessage.ClickedRetry());
      yield* TestHost.settle;
      expect(reads).toBe(2);
      yield* play.expect(total).toExist();
      yield* play.expect(Locator.text("Events per day")).toExist();
      yield* Deferred.succeed(refreshed, []);
      yield* play.expect(total).toBeAbsent();
    }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
  }),
);

it.effect(
  "keeps the open month event during a failed refresh and hides the grid snapshot for a permanent error",
  () => {
    const event = allDay("Library visit", "2026-03-03", "2026-03-04");
    let failure: CalendarReadFailed | undefined;

    const layer = ListEventOccurrences.toLayer(() =>
      failure === undefined ? Effect.succeed([event]) : Effect.fail(failure),
    );

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MonthViewNoDeps, props);
      const visit = button(/^Library visit,/);
      const dialog = HtmlLocator.role("dialog", { name: "Library visit" });

      yield* play.click(visit);
      failure = new CalendarReadFailed({ unreachable: true });
      play.root.send(MonthViewMessage.ClickedRetry());
      yield* TestHost.settle;
      yield* play.expect(dialog).toExist();
      yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();

      failure = new CalendarReadFailed({ permanent: true });
      play.root.send(MonthViewMessage.ClickedRetry());
      yield* TestHost.settle;
      yield* play.expect(visit).toBeAbsent();
      yield* play.expect(dialog).toBeAbsent();
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Couldn’t load events for this month.");
    }).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), layer)));
  },
);
