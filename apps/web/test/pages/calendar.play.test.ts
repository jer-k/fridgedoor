import { GetEventReminderException } from "#reminders/queries/get-event-reminder-exception";
import { SaveException } from "#calendars/components/event-reminder-exception-editor";
import { SaveScheduleChange } from "#calendars/components/schedule-review";
import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { GetDeparturePreparation } from "#calendars/queries/get-departure-preparation";
import { ListPreparationChoices } from "#calendars/queries/list-preparation-choices";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListMembers } from "#members/queries/list-members";
import { GetEventTravel } from "#calendars/queries/get-event-travel";
import {
  PreparationAvailable,
  PreparationChoicesAvailable,
  PreparationUnavailable,
} from "@fridgedoor/domain/departure-preparation";
import { expect, it } from "@effect/vitest";
import { FloatingValue, type Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Deferred, Effect, Layer, Queue, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { calendarDateLabel, calendarDayRange, lastCalendarDate } from "#domain/calendars/day-range";
import {
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "#calendars/components/event-editor";
import {
  ChangeEventPreparation,
  RefreshEventPreparation,
} from "#calendars/components/event-preparation-editor";
import { RefreshEventTravel, SaveEventTravel } from "#calendars/components/event-travel-editor";
import { JumpToDate } from "#calendars/components/jump-to-date";
import { compactCalendarMedia } from "#calendars/components/time-views";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { WriteCalendarChore } from "#calendars/components/calendar-chores";
import { CalendarPageNoDeps, RefreshCalendar } from "#pages/calendar";
import { AppRoute } from "#routes";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { peopleDay } from "../calendars/components/people-view.cases.ts";
import { household } from "../tasks/components/board-fixtures.ts";
import { timed } from "../today/components/today-fixtures.ts";

const preparationLayer = Layer.mergeAll(
  GetDeparturePreparation.toLayer(() =>
    Effect.succeed(PreparationUnavailable.make({ reason: "noTravel" })),
  ),
  ListPreparationChoices.toLayer(() => Effect.die("Unexpected preparation choices read")),
  ChangeEventPreparation.toLayer(() => Effect.die("Unexpected preparation change")),
  SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
  RefreshEventPreparation.layer,
);

const unusedChores = Layer.mergeAll(
  ListTaskOccurrences.toLayer(() => Effect.die("Unexpected chore read")),
  WriteCalendarChore.toLayer(() => Effect.die("Unexpected chore write")),
);

const eventEditorLayer = Layer.mergeAll(
  unusedChores,
  GetStoredEvent.toLayer(() => Effect.fail(new CalendarReadFailed())),
  GetEventReminderException.toLayer(() => Effect.fail(new CalendarReadFailed())),
  SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
  GetEventTravel.toLayer(() =>
    Effect.succeed({ travelMinutes: null, version: null, eventVersion: "1" }),
  ),
  RefreshEventTravel.layer,
  SaveEventTravel.toLayer(() => Effect.die("Unexpected travel write")),
  SaveLocalEvent.toLayer(() => Effect.die("Unexpected editor write")),
  SaveScheduleChange.toLayer(() => Effect.die("Unexpected schedule change")),
  SaveRepeatingEvent.toLayer(() => Effect.die("Unexpected series write")),
  RemoveLocalEvent.toLayer(() => Effect.die("Unexpected event removal")),
);

const editorLayer = Layer.merge(eventEditorLayer, preparationLayer);

const RoutedMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

const RoutedCalendar = Html.component({
  name: "RoutedCalendar",
  props: Schema.Struct({ route: AppRoute, timeZone: Schema.optional(Schema.String) }),
  model: AppRoute,
  message: RoutedMessage,
}).make({
  init: ({ props }) => props.route,
  update: { ChangedRoute: (_, { route }) => route },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => RoutedMessage.ChangedRoute({ route })),
  ],
  view: (h, route) =>
    AppRoute.guards.Calendar(route)
      ? CalendarPageNoDeps(h, { props: { route, timeZone: h.props.timeZone ?? timeZone } })
      : h.div(),
});

const date = "2026-12-12";

const tomorrow = "2026-12-13";

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const from = (date: string) => calendarDayRange(Temporal.PlainDate.from(date), timeZone).query.from;

const eventOn = (title: string, date: string, calendarId: string) => {
  const start = Temporal.Instant.from(from(date)).add({ hours: 10 });

  return timed(title, start.toString(), start.add({ hours: 1 }).toString(), calendarId);
};

const calendars: ReadonlyArray<typeof StoredCalendar.Type> = [
  {
    value: { id: "family", name: "Family", colour: "#27634c", timeZone },
    ownerId: "ada",
    source: "local",
    version: "1",
  },
  {
    value: { id: "pool", name: "Pool", colour: "#6961bd", timeZone },
    ownerId: "max",
    source: "local",
    version: "1",
  },
];

const search = {
  date,
  calendarView: "agenda",
  view: "by-person",
  density: "wall",
  member: "ada",
} as const;

const initialUrl = AppRoute.Calendar.href({ search });

const undated = { ...search, date: undefined };

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

const person = (name: string) => HtmlLocator.role("radio", { name });

const jump = button("Jump to date");

const picker = HtmlLocator.role("dialog", { name: "Jump to date" });

const dayButton = (date: string, locale?: string) =>
  Locator.inside(
    picker,
    button(
      Intl.DateTimeFormat(locale, {
        calendar: "gregory",
        timeZone: "UTC",
        dateStyle: "full",
      }).format(Date.parse(date)),
    ),
  );

it.effect(
  "opens People links, shows each person's day, and keeps the date and filter in history",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));

      const start = {
        ...search,
        date: peopleDay.date,
        member: undefined,
        calendarView: "people",
      } as const;

      const history = Router.memoryHistory(AppRoute.Calendar.href({ search: start }));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, {
          route: AppRoute.Calendar({ search: start }),
          timeZone: peopleDay.timeZone,
        });

        const column = (name: string) => HtmlLocator.role("region", { name });
        const ada = column("Ada");
        const max = column("Max");
        const shared = column("Shared / unassigned");
        const walk = button(/Walk at the arboretum/);
        const maxWalk = Locator.inside(max, walk);
        const details = HtmlLocator.role("dialog", { name: "Walk at the arboretum" });

        yield* play.expect(person("People")).toHaveAttribute("aria-checked", "true");
        yield* play.expect(Locator.inside(ada, button(/All day.*School winter fair/))).toExist();
        yield* play.expect(Locator.inside(ada, button(/Until.*Overnight trip/))).toExist();
        yield* play.expect(Locator.inside(ada, button(/Overlap.*Choir rehearsal/))).toExist();
        yield* play.expect(Locator.inside(ada, button(/Overlap.*Swim practice/))).toExist();
        yield* play.expect(Locator.inside(ada, button(/Overlap.*Piano lesson/))).toBeAbsent();
        yield* play.expect(Locator.inside(ada, button(/Piano lesson/))).toExist();
        yield* play.expect(Locator.inside(shared, button(/Dinner with Grandma/))).toExist();
        yield* play.expect(Locator.inside(ada, walk)).toExist();
        yield* play.focus(maxWalk);
        yield* play.click(maxWalk);
        yield* play.expect(details).toExist();
        yield* play.expect(maxWalk).toHaveAttribute("aria-expanded", "true");
        yield* play.expect(Locator.inside(ada, walk)).toHaveAttribute("aria-expanded", "false");
        yield* play
          .expect(Locator.inside(details, Locator.text("Calendar: Max’s calendar")))
          .toExist();
        yield* play.click(Locator.inside(details, button("Close")));
        yield* play.expect(details).toBeAbsent();
        yield* play.expect(maxWalk).toHaveAttribute("aria-expanded", "false");

        yield* play.click(person("Max"));
        yield* play.expect(ada).toBeAbsent();
        yield* play.expect(shared).toBeAbsent();
        yield* play.expect(maxWalk).toExist();

        const filtered = { ...start, member: "max" };
        expect(history.current().url).toBe(AppRoute.Calendar.href({ search: filtered }));
        yield* play.click(button("Next day"));
        yield* play.expect(maxWalk).toBeAbsent();
        expect(history.current().url).toBe(
          AppRoute.Calendar.href({ search: { ...filtered, date: tomorrow } }),
        );

        yield* Effect.sync(() => history.go(-2));
        yield* play.expect(ada).toExist();
        yield* play.expect(shared).toExist();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, history }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(peopleDay.calendars)),
            ListMembers.toLayer(() => Effect.succeed(peopleDay.members)),
            ListEventOccurrences.toLayer(({ from, members, timeZone: zone }) =>
              Effect.sync(() => {
                expect(zone).toBe(peopleDay.timeZone);

                if (from !== "2026-12-12T08:00:00Z") return [];

                const ids = new Set(
                  peopleDay.calendars
                    .filter(({ ownerId }) => members === undefined || members[0] === ownerId)
                    .map(({ value }) => value.id),
                );

                return peopleDay.occurrences.filter(({ event }) => ids.has(event.calendarId));
              }),
            ),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("navigates by date and person with history, stable focus, and scoped event results", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const olderRequest = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const history = Router.memoryHistory(initialUrl);
    const originalEvent = eventOn("Library visit", date, "family");
    const delayedEvent = eventOn("Walk the dog", tomorrow, "family");
    const newEvent = eventOn("Swim lesson", tomorrow, "pool");

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route: AppRoute.Calendar({ search }) });
      const previousEvent = button(/Library visit/);
      const next = button("Next day");
      const max = person("Max");
      const details = HtmlLocator.role("dialog", { name: "Library visit" });

      const dayButton = Locator.attr("data-part", "day-button");

      yield* play.expect(dayButton).toHaveAttributes({ "aria-haspopup": "dialog", id: /\S/u });
      yield* play.click(dayButton);
      yield* play.expect(HtmlLocator.role("dialog", { name: /^Schedule for /u })).toExist();
      yield* play.click(button("Close"));

      yield* play.expect(previousEvent).toExist();
      yield* play.expect(previousEvent).toHaveAttributes({ "aria-haspopup": "dialog", id: /\S/u });
      yield* play.expect(person("Ada")).toHaveAttributes({ "aria-checked": "true" });
      yield* play.focus(previousEvent);
      yield* play.click(previousEvent);
      yield* play.expect(details).toExist();
      yield* play.expect(Locator.inside(details, Locator.text("Ada", { exact: true }))).toExist();
      yield* play
        .expect(Locator.inside(details, Locator.text("Family", { exact: true })))
        .toExist();
      yield* play.click(button("Close"));
      yield* play.expect(details).toBeAbsent();

      yield* play.focus(next);
      yield* play.click(next);
      yield* play.expect(next).toBeFocused();
      yield* play.expect(previousEvent).toBeAbsent();
      yield* play.expect(Locator.text("Loading calendar…")).toExist();

      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...search, date: tomorrow } }),
      );

      yield* play.focus(max);
      yield* play.click(max);
      yield* play.expect(max).toBeFocused();
      yield* play.expect(max).toHaveAttributes({ "aria-checked": "true" });
      yield* play.expect(button(/Swim lesson/)).toExist();
      yield* Deferred.succeed(olderRequest, [delayedEvent]);
      yield* TestHost.settle;
      yield* play.expect(button(/Walk the dog/)).toBeAbsent();

      expect(history.entries()).toEqual([
        initialUrl,
        AppRoute.Calendar.href({ search: { ...search, date: tomorrow } }),
        AppRoute.Calendar.href({ search: { ...search, date: tomorrow, member: "max" } }),
      ]);

      yield* Effect.sync(() => history.go(-1));
      yield* play.expect(person("Ada")).toHaveAttributes({ "aria-checked": "true" });
      yield* play.expect(button(/Walk the dog/)).toExist();
      yield* play.expect(button(/Swim lesson/)).toBeAbsent();

      yield* Effect.sync(() => history.go(-1));
      yield* play.expect(previousEvent).toExist();
      yield* play.expect(HtmlLocator.role("dialog", { name: "Library visit" })).toBeAbsent();

      yield* Effect.sync(() => history.go(2));
      yield* play.expect(max).toHaveAttributes({ "aria-checked": "true" });
      yield* play.expect(button(/Swim lesson/)).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer((args) => {
            if (args.from === from(date)) return Effect.succeed([originalEvent]);

            if (args.members?.[0] === "ada") return Deferred.await(olderRequest);

            return Effect.succeed([newEvent]);
          }),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("reconnects when visible and allows clearing a member removed from the roster", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const history = Router.memoryHistory(initialUrl);
    const signals = yield* Queue.unbounded<"ready" | "changed">();
    let connections = 0;
    let closed = 0;
    let roster = household;
    let adaEvent = eventOn("Library visit", date, "family");
    const poolEvent = eventOn("Swim lesson", date, "pool");

    const changes = Stream.unwrap(
      Effect.acquireRelease(
        Effect.sync(() => {
          connections++;

          return Stream.concat(Stream.succeed("ready" as const), Stream.fromQueue(signals));
        }),
        () =>
          Effect.sync(() => {
            closed++;
          }),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route: AppRoute.Calendar({ search }) });
      yield* play.expect(button(/Library visit/)).toExist();

      adaEvent = eventOn("Market visit", date, "family");
      yield* Queue.offer(signals, "changed");
      yield* TestHost.settle;
      yield* play.expect(button(/Market visit/)).toExist();

      yield* TestHost.setVisible(false);
      yield* TestHost.settle;
      expect(connections).toBe(1);
      expect(closed).toBe(1);
      roster = household.filter(({ id }) => id !== "ada");

      yield* TestHost.setVisible(true);
      yield* play.expect(Locator.text("This person is no longer in the household")).toExist();
      yield* play.expect(button(/Market visit/)).toBeAbsent();
      expect(connections).toBe(2);
      expect(history.current().url).toBe(initialUrl);

      yield* play.click(person("Everyone"));
      yield* play.expect(button(/Swim lesson/)).toExist();
      yield* play.expect(person("Everyone")).toHaveAttributes({ "aria-checked": "true" });
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...search, member: undefined } }),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, changes),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.sync(() => roster)),
          ListEventOccurrences.toLayer((args) =>
            Effect.sync(() => (args.members?.[0] === "ada" ? [adaEvent] : [adaEvent, poolEvent])),
          ),
        ),
      ),
      Effect.scoped,
    );

    expect(closed).toBe(2);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("shows the first date in a new element, and announces only later ones", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const history = Router.memoryHistory(AppRoute.Calendar.href({ search: undated }));

    const announced = Locator.and(
      Locator.attr("aria-live", "polite"),
      Locator.attr("aria-atomic", "true"),
    );

    yield* TestHost.setVisible(false);
    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, {
        route: AppRoute.Calendar({ search: undated }),
      });

      const heading = () => HtmlLocator.getByRole(play.root.container, "heading", { level: 2 });

      yield* play.expect(HtmlLocator.role("heading", { name: "Loading date…" })).toExist();
      yield* play.expect(announced).toBeAbsent();
      yield* play.expect(jump).toHaveAttribute("aria-disabled", "true");
      const waiting = heading();

      yield* TestHost.setVisible(true);
      yield* play.expect(announced).toHaveText("Tuesday, December 1, 2026");
      expect(heading()).not.toBe(waiting);
      const dated = heading();

      yield* play.click(button("Next day"));
      yield* play.expect(announced).toHaveText("Wednesday, December 2, 2026");
      expect(heading()).toBe(dated);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(() => Effect.succeed([])),
        ),
      ),
      Effect.scoped,
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("resumes following local midnight with Today and restores a pinned date on Back", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(from(tomorrow)) - 1_000);
    const history = Router.memoryHistory(initialUrl);
    const current = eventOn("Evening walk", date, "family");
    const next = eventOn("Morning swim", tomorrow, "family");

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route: AppRoute.Calendar({ search }) });
      const today = button("Today");

      yield* play.expect(button(/Evening walk/)).toExist();
      yield* play.click(today);
      yield* play.expect(today).toBeDisabled();
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...search, date: undefined } }),
      );

      const beforePick = history.entries();
      yield* play.click(jump);
      yield* play.expect(picker).toExist();
      yield* play.click(dayButton(date));
      yield* play.expect(picker).toBeAbsent();
      expect(history.entries()).toEqual(beforePick);
      yield* play.expect(today).toBeDisabled();

      yield* TestClock.adjust(1_000);
      yield* play.expect(button(/Morning swim/)).toExist();
      yield* play.expect(button(/Evening walk/)).toBeAbsent();
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      history.go(-1);
      yield* play.expect(button(/Evening walk/)).toExist();
      yield* play.expect(button(/Morning swim/)).toBeAbsent();
      expect(history.current().url).toBe(initialUrl);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(({ from: start }) =>
            Effect.succeed([start === from(date) ? current : next]),
          ),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

const removableEvent = eventOn("Evening walk", date, "family");

const liveOccurrences: ReadonlyArray<Occurrence> = [removableEvent];

const liveHousehold = { occurrences: liveOccurrences, calendars, members: household };

const dayOpener = Locator.attr("data-part", "day-button");

const dayDialog = HtmlLocator.role("dialog", { name: /^Schedule for /u });

const eventOpener = button(/Evening walk/u);

const eventDialog = HtmlLocator.role("dialog", { name: "Evening walk" });

it.effect.each([
  {
    reason: "the last event is deleted",
    opener: dayOpener,
    dialog: dayDialog,
    changed: { ...liveHousehold, occurrences: [] },
  },
  {
    reason: "the event moves to another day",
    opener: eventOpener,
    dialog: eventDialog,
    changed: {
      ...liveHousehold,
      occurrences: [eventOn("Evening walk", tomorrow, "family")],
    },
  },
  {
    reason: "the event's calendar is removed",
    opener: eventOpener,
    dialog: eventDialog,
    changed: {
      ...liveHousehold,
      calendars: calendars.filter(({ value }) => value.id !== "family"),
    },
  },
  {
    reason: "the calendar's owner leaves the roster",
    opener: eventOpener,
    dialog: eventDialog,
    changed: {
      ...liveHousehold,
      members: household.filter(({ id }) => id !== "ada"),
    },
  },
] as const)(
  "keeps the details closed after $reason and the event returns",
  ({ opener, dialog, changed }) =>
    Effect.gen(function* () {
      const route = AppRoute.Calendar({ search: { ...search, member: undefined } });
      const signals = yield* Queue.unbounded<"changed">();
      let snapshot: typeof liveHousehold = liveHousehold;
      const publish = Queue.offer(signals, "changed").pipe(Effect.andThen(TestHost.settle));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route });

        yield* play.click(opener);
        yield* play.expect(dialog).toExist();

        snapshot = changed;
        yield* publish;
        yield* play.expect(Locator.text("No events scheduled.")).toExist();
        yield* play.expect(dialog).toBeAbsent();

        snapshot = liveHousehold;
        yield* publish;
        yield* play.expect(opener).toHaveAttribute("aria-pressed", "false");
        yield* play.expect(dialog).toBeAbsent();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.fromQueue(signals)),
            ListCalendars.toLayer(() => Effect.sync(() => snapshot.calendars)),
            ListMembers.toLayer(() => Effect.sync(() => snapshot.members)),
            ListEventOccurrences.toLayer(() => Effect.sync(() => snapshot.occurrences)),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "keeps same-day details on wake and clears yesterday's agenda on the next local day",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(from(tomorrow)) - 5_000);
      const route = AppRoute.Calendar({ search: { ...search, date: undefined } });
      const url = AppRoute.print(route);
      const history = Router.memoryHistory(url);
      const next = yield* Deferred.make<ReadonlyArray<Occurrence>>();

      const nextDay = new Intl.DateTimeFormat(undefined, {
        calendar: "gregory",
        dateStyle: "full",
        timeZone: "UTC",
      }).format(Date.parse(tomorrow));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route });

        yield* play.click(eventOpener);
        yield* play.expect(eventDialog).toExist();

        yield* TestHost.setVisible(false);
        yield* TestClock.adjust(2_000);
        yield* TestHost.setVisible(true);
        yield* play.expect(eventDialog).toExist();

        yield* TestHost.setVisible(false);
        yield* TestClock.adjust(4_000);
        yield* TestHost.setVisible(true);
        yield* play.expect(eventOpener).toBeAbsent();
        yield* play.expect(eventDialog).toBeAbsent();
        yield* play.expect(HtmlLocator.role("heading", { name: nextDay, level: 2 })).toExist();
        yield* play.expect(Locator.text("Loading calendar…")).toExist();

        yield* Deferred.succeed(next, [eventOn("Morning swim", tomorrow, "family")]);
        yield* play.expect(button(/Morning swim/u)).toExist();
        yield* play.expect(eventDialog).toBeAbsent();
        yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
        expect(history.entries()).toEqual([url]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, history }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(({ from: start }) =>
              start === from(date) ? Effect.succeed([removableEvent]) : Deferred.await(next),
            ),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect.each([
  { calendarView: "day", pinned: tomorrow, arriving: tomorrow },
  { calendarView: "week", pinned: "2026-12-14", arriving: "2026-12-14" },
  { calendarView: "week", pinned: "2026-12-07", arriving: "2026-12-14" },
] as const)(
  "updates the $calendarView grid on $arriving while pinned to $pinned without resetting focus",
  ({ calendarView, pinned, arriving }) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(from(arriving)) - 1_000);
      const route = AppRoute.Calendar({ search: { ...search, calendarView, date: pinned } });
      const history = Router.memoryHistory(AppRoute.print(route));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route });
        const locale = Intl.DateTimeFormat().resolvedOptions().locale;

        const heading = Locator.and(
          Locator.attr("data-part", "day-header"),
          Locator.attr("aria-label", calendarDateLabel(arriving, locale)),
        );

        const slot = Locator.and(
          Locator.attr("data-calendar-day", pinned),
          Locator.attr("data-calendar-minute", "540"),
        );

        yield* play.expect(heading).toHaveAttributes({ "aria-current": false });
        yield* play.focus(slot);
        yield* play.expect(slot).toHaveAttribute("tabindex", "0");
        yield* TestClock.adjust(1_000);
        yield* play.expect(heading).toHaveAttribute("aria-current", "date");
        yield* play.expect(slot).toBeFocused();
        yield* play.expect(slot).toHaveAttribute("tabindex", "0");
        expect(history.current().url).toBe(AppRoute.print(route));
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, history }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ),
        ),
      );
    }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
);

it.effect("browses across years without navigating and opens the selected leap day", () => {
  const originalSearch = { ...search, date: "2027-12-29" };
  const originalUrl = AppRoute.Calendar.href({ search: originalSearch });
  const history = Router.memoryHistory(originalUrl);
  const leapDay = "2028-02-29";
  const event = eventOn("Leap day party", leapDay, "family");

  return Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2027-12-01T18:00:00Z"));

    const play = yield* HtmlPlay.make(RoutedCalendar, {
      route: AppRoute.Calendar({ search: originalSearch }),
    });

    const originalDay = dayButton(originalSearch.date);
    const januaryDay = dayButton("2028-01-29");
    const februaryDay = dayButton(leapDay);
    const leapDayEvent = button(/Leap day party/);

    yield* play.focus(jump);
    yield* play.click(jump);
    yield* play.expect(picker).toExist();
    yield* play.expect(originalDay).toHaveAttribute("autofocus", "");
    yield* play.focus(originalDay);
    yield* play.press("PageDown");
    yield* play.expect(januaryDay).toBeFocused();
    expect(history.entries()).toEqual([originalUrl]);

    yield* play.click(button("Cancel"));
    yield* play.expect(picker).toBeAbsent();
    yield* play.expect(jump).toHaveAttribute("aria-expanded", "false");
    expect(history.entries()).toEqual([originalUrl]);

    yield* play.click(jump);
    yield* play.expect(originalDay).toHaveAttribute("autofocus", "");
    yield* play.focus(originalDay);
    yield* play.press("PageDown");
    yield* play.press("PageDown");
    yield* play.expect(februaryDay).toBeFocused();
    expect(history.entries()).toEqual([originalUrl]);
    yield* play.click(februaryDay);

    yield* play.expect(picker).toBeAbsent();
    yield* play.expect(jump).toHaveAttribute("aria-expanded", "false");
    yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
    yield* play.expect(leapDayEvent).toExist();
    expect(history.entries()).toEqual([
      originalUrl,
      AppRoute.Calendar.href({ search: { ...originalSearch, date: leapDay } }),
    ]);

    yield* play.click(jump);
    yield* play.expect(februaryDay).toHaveAttribute("autofocus", "");
    yield* play.expect(februaryDay).toHaveAttribute("data-selected", "");
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        TestHost.layer(),
        Router.memory({ routes: AppRoute, history }),
        RefreshCalendar.layer,
        editorLayer,
        Layer.succeed(HouseholdChanges, Stream.never),
        ListCalendars.toLayer(() => Effect.succeed(calendars)),
        ListMembers.toLayer(() => Effect.succeed(household)),
        ListEventOccurrences.toLayer((args) =>
          Effect.succeed(args.from === from(leapDay) ? [event] : []),
        ),
      ),
    ),
  );
});

it.effect("can open at the last Calendar date and disables dates beyond it", () =>
  Effect.gen(function* () {
    const locale = "en-US";

    const play = yield* HtmlPlay.make(JumpToDate, {
      date: lastCalendarDate,
      now: "2026-12-01T18:00:00Z",
      timeZone: "UTC",
      locale,
    });

    const lastDay = dayButton(lastCalendarDate, locale);

    yield* play.click(jump);
    yield* play.expect(HtmlLocator.role("grid", { name: "December 9998" })).toExist();
    yield* play.expect(button("Next month")).toBeDisabled();
    yield* play.expect(dayButton("9999-01-01", locale)).toBeDisabled();
    yield* play.expect(lastDay).toHaveAttribute("autofocus", "");
    yield* play.focus(lastDay);
    yield* play.press("ArrowRight");
    yield* play.expect(lastDay).toBeFocused();
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("restores the view and date across week paging, resizing, and member changes", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const start = { ...search, date: "2026-12-28", calendarView: undefined };
    const url = AppRoute.Calendar.href({ search: start });
    const history = Router.memoryHistory(url);
    const lateAda = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const oldEvent = eventOn("Ada’s New Year walk", "2027-01-01", "family");
    const newEvent = eventOn("Max’s New Year swim", "2027-01-01", "pool");

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, {
        route: AppRoute.Calendar({ search: start }),
      });

      const week = person("Week");

      const columns = Locator.inside(
        Locator.attr("data-current", ""),
        Locator.attr("data-part", "day-column"),
      );

      const header = (date: string) =>
        button(calendarDateLabel(date, Intl.DateTimeFormat().resolvedOptions().locale));

      const monday = header("2026-12-28");
      const thursday = header("2026-12-31");

      yield* play.expect(person("Agenda")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(person("Month")).toHaveAttribute("aria-checked", "false");
      yield* play.click(week);
      yield* play.expect(columns).toHaveCount(7);
      yield* play.focus(monday);
      yield* play.press("PageDown");
      yield* play.expect(header("2027-01-04")).toBeFocused();
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...start, calendarView: "week", date: "2027-01-04" } }),
      );

      history.go(-1);
      yield* play.expect(monday).toExist();
      yield* TestMediaQueries.set(compactCalendarMedia, true);
      yield* play.expect(columns).toHaveCount(3);
      yield* play.expect(thursday).toBeAbsent();
      yield* play.focus(monday);
      yield* play.press("PageDown");
      yield* play.expect(thursday).toBeFocused();
      yield* play.expect(header("2027-01-01")).toExist();
      yield* play.expect(header("2027-01-02")).toExist();

      yield* play.click(person("Max"));
      yield* play.expect(button(/Max’s New Year swim/)).toExist();
      yield* Deferred.succeed(lateAda, [oldEvent]);
      yield* TestHost.settle;
      yield* play.expect(button(/Ada’s New Year walk/)).toBeAbsent();

      yield* play.click(person("Day"));
      yield* play.expect(columns).toHaveCount(1);
      yield* play.click(button("Next day"));
      yield* play.expect(button(/Max’s New Year swim/)).toExist();

      const daySearch = {
        ...start,
        date: "2027-01-01",
        calendarView: "day",
        member: "max",
      } as const;

      expect(history.current().url).toBe(AppRoute.Calendar.href({ search: daySearch }));
      history.go(-2);
      yield* play.expect(week).toHaveAttribute("aria-checked", "true");
      yield* play.expect(thursday).toExist();
      yield* play.expect(person("Max")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(button(/Max’s New Year swim/)).toExist();
      history.go(2);
      yield* play.expect(person("Day")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(button(/Max’s New Year swim/)).toExist();
      expect(history.current().url).toBe(AppRoute.Calendar.href({ search: daySearch }));

      const today = button("Today");

      yield* play.click(today);
      yield* play.expect(today).toBeDisabled();
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...daySearch, date: undefined } }),
      );
      history.go(-1);
      yield* play.expect(button(/Max’s New Year swim/)).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer((args) => {
            if (args.members?.[0] === "ada" && args.from === from("2026-12-31")) {
              return Deferred.await(lateAda);
            }

            return Effect.succeed(
              args.members?.[0] === "max" &&
                args.from <= newEvent.startInstant &&
                args.to > newEvent.startInstant
                ? [newEvent]
                : [],
            );
          }),
        ),
      ),
    );
  }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
);

it.effect("shows overlapping events and read-only details and refreshes the active day", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const daySearch = { ...search, calendarView: "day" } as const;
    const history = Router.memoryHistory(AppRoute.Calendar.href({ search: daySearch }));
    const signals = yield* Queue.unbounded<"changed">();
    const boundary = Temporal.Instant.from(from(date));

    const overnight = timed(
      "Overnight train",
      boundary.subtract({ minutes: 45 }).toString(),
      boundary.add({ minutes: 60 }).toString(),
      "family",
    );

    const overlapping = timed(
      "Early breakfast",
      boundary.add({ minutes: 15 }).toString(),
      boundary.add({ minutes: 90 }).toString(),
      "family",
    );

    let events: ReadonlyArray<Occurrence> = [overnight, overlapping];
    let subscribed = false;

    const changes = Stream.unwrap(
      Effect.acquireRelease(
        Effect.sync(() => {
          subscribed = true;

          return Stream.fromQueue(signals);
        }),
        () =>
          Effect.sync(() => {
            subscribed = false;
          }),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, {
        route: AppRoute.Calendar({ search: daySearch }),
      });

      const train = button(/Overnight train/);
      const details = HtmlLocator.role("dialog", { name: "Overnight train" });
      const schedule = HtmlLocator.role("dialog", { name: /Schedule for/ });

      yield* play.expect(train).toHaveAttribute("data-continues-before", "");
      yield* play.expect(button(/Early breakfast/)).toExist();
      yield* play.click(
        button(calendarDateLabel(date, Intl.DateTimeFormat().resolvedOptions().locale)),
      );
      yield* play.click(Locator.inside(schedule, train));
      yield* play.expect(details).toExist();
      yield* play.expect(Locator.inside(details, button("Close"))).toBeFocused();
      yield* play.expect(Locator.inside(details, Locator.text("Ada"))).toExist();
      yield* play.expect(Locator.inside(details, Locator.text("Family"))).toExist();

      events = [overlapping];
      yield* Queue.offer(signals, "changed");
      yield* play.expect(details).toBeAbsent();
      yield* play.expect(train).toBeAbsent();
      yield* play.expect(button(/Early breakfast/)).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, changes),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(({ from: start }) =>
            Effect.sync(() => (start === from(date) ? events : [])),
          ),
        ),
      ),
      Effect.scoped,
    );

    expect(subscribed).toBe(false);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "switches to Month, clamps paging, and keeps Today, Jump and history on the same route",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2027-03-15T12:00:00Z"));
      const start = { ...search, date: "2027-01-31" };
      const url = AppRoute.Calendar.href({ search: start });
      const history = Router.memoryHistory(url);
      const locale = Intl.DateTimeFormat().resolvedOptions().locale;

      const monthUrl = (date?: string) =>
        AppRoute.Calendar.href({ search: { ...start, date, calendarView: "month" } });

      const day = (date: string) => button(calendarDateLabel(date, locale));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, {
          route: AppRoute.Calendar({ search: start }),
        });

        const next = button("Next month");

        yield* play.click(person("Month"));
        yield* play.expect(person("Month")).toHaveAttribute("aria-checked", "true");
        expect(history.current().url).toBe(monthUrl(start.date));

        yield* play.focus(next);
        yield* play.click(next);
        yield* play.expect(next).toBeFocused();
        yield* play.expect(day("2027-02-28")).toHaveAttribute("data-selected", "");
        expect(history.current().url).toBe(monthUrl("2027-02-28"));

        history.go(-1);
        yield* play.focus(day(start.date));
        yield* play.press("PageDown");
        yield* play.expect(day("2027-02-28")).toBeFocused();
        expect(history.current().url).toBe(monthUrl("2027-02-28"));

        yield* play.click(jump);
        yield* play.click(dayButton("2027-02-19", locale));
        yield* play.expect(picker).toBeAbsent();
        expect(history.current().url).toBe(monthUrl("2027-02-19"));

        yield* play.click(button("Today"));
        yield* play.expect(button("Today")).toBeDisabled();
        yield* play.expect(day("2027-03-15")).toHaveAttribute("aria-current", "date");
        expect(history.current().url).toBe(monthUrl());

        history.go(-1);
        yield* play.expect(day("2027-02-19")).toHaveAttribute("data-selected", "");
        history.go(1);
        yield* play.expect(day("2027-03-15")).toHaveAttribute("data-selected", "");
        yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, history }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("opens Month dates and overflow in Agenda and discards delayed member results", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const start = { ...search, date: "2026-12-31", calendarView: "month" } as const;
    const url = AppRoute.Calendar.href({ search: start });
    const history = Router.memoryHistory(url);
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    const busyDate = "2026-12-15";
    const paddingDate = "2027-01-01";

    const events = [
      eventOn("New Year brunch", paddingDate, "family"),
      eventOn("Breakfast", busyDate, "family"),
      eventOn("Dog walk", busyDate, "family"),
      eventOn("Shop for groceries", busyDate, "family"),
    ];

    const delayed = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const stale = eventOn("Stale swim lesson", busyDate, "pool");

    const agendaUrl = (date: string) =>
      AppRoute.Calendar.href({ search: { ...start, date, calendarView: "agenda" } });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, {
        route: AppRoute.Calendar({ search: start }),
      });

      const brunch = button(/New Year brunch/);
      const overflow = button(`+1 more event, ${calendarDateLabel(busyDate, locale)}`);
      const details = HtmlLocator.role("dialog", { name: "New Year brunch" });

      yield* play.click(brunch);
      yield* play.expect(Locator.inside(details, Locator.text("Calendar: Family"))).toExist();
      yield* play.click(button("Close"));
      yield* play.click(overflow);
      yield* play.expect(person("Agenda")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(button(/Shop for groceries/)).toExist();
      expect(history.current().url).toBe(agendaUrl(busyDate));

      history.go(-1);
      yield* play.click(button(`${calendarDateLabel(paddingDate, locale)}, 1 event`));
      yield* play.expect(brunch).toExist();
      expect(history.current().url).toBe(agendaUrl(paddingDate));

      history.go(-1);
      yield* play.expect(person("Month")).toHaveAttribute("aria-checked", "true");
      yield* play.click(person("Max"));
      yield* play.expect(Locator.text("Loading events…")).toExist();
      yield* play.expect(brunch).toBeAbsent();
      yield* play.click(person("Everyone"));
      yield* play.expect(brunch).toExist();
      yield* Deferred.succeed(delayed, [stale]);
      yield* TestHost.settle;
      yield* play.expect(button(/Stale swim lesson/)).toBeAbsent();
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...start, member: undefined } }),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(({ from, to, members }) =>
            members?.[0] === "max"
              ? Deferred.await(delayed)
              : Effect.succeed(
                  events.filter(({ startInstant }) => from <= startInstant && startInstant < to),
                ),
          ),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("disables month arrows at the first and last supported months", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const start = { ...search, date: "9998-11-30", calendarView: "month" } as const;
    const history = Router.memoryHistory(AppRoute.Calendar.href({ search: start }));

    yield* Effect.gen(function* () {
      const router = yield* Router.Router;

      const play = yield* HtmlPlay.make(RoutedCalendar, {
        route: AppRoute.Calendar({ search: start }),
      });

      yield* play.click(button("Next month"));
      yield* play.expect(button("Next month")).toHaveAttribute("aria-disabled", "true");
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...start, date: "9998-12-30" } }),
      );
      yield* play.click(button("Previous month"));
      expect(history.current().url).toBe(AppRoute.Calendar.href({ search: start }));

      yield* router.push(AppRoute.Calendar({ search: { ...start, date: "0001-01-31" } }));
      yield* play.expect(button("Previous month")).toHaveAttribute("aria-disabled", "true");
      yield* play.click(button("Next month"));
      expect(history.current().url).toBe(
        AppRoute.Calendar.href({ search: { ...start, date: "0001-02-28" } }),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(() => Effect.succeed([])),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("opens the stored one-off draft from Agenda details, preserving it through refresh", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const history = Router.memoryHistory(initialUrl);
    const changes = yield* Queue.unbounded<"ready" | "changed">();
    const occurrence = eventOn("Agenda title", date, "family");
    const original = { ...occurrence.event, title: "Stored title" };
    let records: ReadonlyArray<Occurrence> = [occurrence];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route: AppRoute.Calendar({ search }) });
      const editor = HtmlLocator.role("dialog", { name: "Edit event" });
      const title = Locator.inside(editor, HtmlLocator.role("textbox", { name: "Title" }));

      yield* play.click(button(/Agenda title/));
      yield* play.click(button("Edit event"));
      yield* play.expect(title).toHaveValue("Stored title");
      yield* play.type(title, "Draft title");
      records = [];
      yield* Queue.offer(changes, "changed");
      yield* play.expect(title).toHaveValue("Draft title");
      yield* play.click(button("Cancel"));
      yield* play.expect(editor).toBeAbsent();
      yield* play.expect(button(/Agenda title/)).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(() => Effect.sync(() => records)),
          GetStoredEvent.toLayer(() =>
            Effect.succeed({ value: { event: original, overrides: [] }, version: "original" }),
          ),
          unusedChores,
          preparationLayer,
          GetEventTravel.toLayer(() => Effect.fail(new CalendarReadFailed())),
          GetEventReminderException.toLayer(() => Effect.fail(new CalendarReadFailed())),
          SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
          RefreshEventTravel.layer,
          SaveEventTravel.toLayer(() => Effect.die("Unexpected travel write")),
          SaveLocalEvent.toLayer(() => Effect.die("Unexpected editor write")),
          SaveScheduleChange.toLayer(() => Effect.die("Unexpected schedule change")),
          SaveRepeatingEvent.toLayer(() => Effect.die("Unexpected series write")),
          RemoveLocalEvent.toLayer(() => Effect.die("Unexpected event removal")),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("retains a pinned date and an open event draft during a household zone change", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-12T02:30:00Z"));
    const route = AppRoute.Calendar({ search });
    const history = Router.memoryHistory(AppRoute.print(route));
    const reads: Array<{ readonly from: string; readonly timeZone: string }> = [];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route, timeZone: "Pacific/Honolulu" });
      const title = HtmlLocator.role("textbox", { name: "Title" });

      yield* play.click(button("Add event"));
      yield* play.type(title, "Keep this draft");

      play.root.setProps({ route, timeZone: "Asia/Tokyo" });

      yield* play.expect(title).toHaveValue("Keep this draft");
      expect(history.current().url).toBe(AppRoute.print(route));
      expect(reads.at(-1)).toEqual({ from: "2026-12-11T15:00:00Z", timeZone: "Asia/Tokyo" });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          RefreshCalendar.layer,
          editorLayer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(({ from, timeZone }) =>
            Effect.sync(() => {
              reads.push({ from, timeZone });

              return [];
            }),
          ),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);

it.effect.each([
  { calendarView: "agenda", focus: "Calendar agenda" },
  { calendarView: "month", focus: "Calendar month" },
  { calendarView: "day", focus: "Calendar day" },
  { calendarView: "week", focus: "Calendar week" },
  { calendarView: "people", focus: "Calendar people" },
] as const)(
  "reconciles floating details in $calendarView after a peer changes the zone",
  ({ calendarView, focus }) =>
    Effect.gen(function* () {
      const oldZone = "Pacific/Honolulu";
      const newZone = "Asia/Tokyo";
      const wallTime = FloatingValue.make({ value: `${date}T09:00:00` });
      const endWallTime = FloatingValue.make({ value: `${date}T10:00:00` });

      const occurrence = (zone: string) => {
        const start = Temporal.PlainDateTime.from(wallTime.value).toZonedDateTime(zone);
        const end = start.add({ hours: 1 });

        const result = timed(
          "Morning practice",
          start.toInstant().toString(),
          end.toInstant().toString(),
        );

        return {
          ...result,
          start: wallTime,
          end: endWallTime,
          recurrenceId: wallTime,
          event: { ...result.event, start: wallTime, end: endWallTime },
        };
      };

      const original = occurrence(oldZone);
      const updated = occurrence(newZone);
      const moved = yield* Deferred.make<ReadonlyArray<Occurrence>>();
      const deleted = yield* Deferred.make<ReadonlyArray<Occurrence>>();
      const route = AppRoute.Calendar({ search: { ...search, calendarView } });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route, timeZone: oldZone });
        const dialog = HtmlLocator.role("dialog", { name: "Morning practice" });

        const timing = (instant: string) =>
          Locator.inside(dialog, Locator.attr("datetime", instant));

        const clock = new Intl.DateTimeFormat(undefined, {
          timeZone: oldZone,
          hour: "numeric",
          minute: "2-digit",
        }).format(Date.parse(original.startInstant));

        const minutes = HtmlLocator.label("Travel minutes");

        yield* play.click(button(/^(?!Resize ).*Morning practice/u));
        yield* play.type(minutes, "25");
        play.root.setProps({ route, timeZone: newZone });
        yield* play.expect(timing(original.startInstant)).toHaveText(clock);
        yield* play
          .expect(Locator.inside(dialog, Locator.text("Updating event details…")))
          .toExist();
        yield* play.expect(Locator.inside(dialog, Locator.attr("inert", ""))).toExist();

        yield* Deferred.succeed(moved, [updated]);
        yield* play.expect(timing(updated.startInstant)).toHaveText(clock);
        yield* play.expect(minutes).toHaveValue("25");

        play.root.setProps({ route, timeZone: "UTC" });
        yield* play.expect(timing(updated.startInstant)).toHaveText(clock);
        yield* Deferred.succeed(deleted, []);
        yield* play.expect(dialog).toBeAbsent();
        yield* play
          .expect(HtmlLocator.role("region", { name: focus }))
          .toHaveAttributes({ "data-final-focus": /\S/u });

        play.root.setProps({ route, timeZone: oldZone });
        yield* play.expect(button(/^(?!Resize ).*Morning practice/u)).toExist();
        yield* play.expect(dialog).toBeAbsent();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(({ timeZone }) =>
              timeZone === oldZone
                ? Effect.succeed([original])
                : Deferred.await(timeZone === newZone ? moved : deleted),
            ),
          ),
        ),
      );
    }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
);

it.effect("keeps a selected preparation chore for review after a peer changes the zone", () =>
  Effect.gen(function* () {
    const oldZone = "UTC";
    const newZone = "America/Los_Angeles";
    const route = AppRoute.Calendar({ search });
    const practice = timed("Basketball practice", `${date}T19:00:00Z`, `${date}T20:00:00Z`);

    const choice = {
      title: "Pack bag",
      target: {
        taskId: "bag",
        occurrenceKey: "once",
        partOfDay: null,
        memberId: "ada",
        taskVersion: "1",
        memberVersion: "1",
      },
    } as const;

    const revisions = { eventVersion: "1", travelVersion: "1", version: null };
    const refreshed = yield* Deferred.make<ReadonlyArray<Occurrence>>();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedCalendar, { route, timeZone: oldZone });
      const chore = HtmlLocator.role("combobox", { name: "Personal chore" });
      const label = "Pack bag · Ada";

      yield* play.click(button(/Basketball practice/u));
      yield* play.click(chore);
      yield* play.click(HtmlLocator.role("option", { name: label }));
      yield* play.expect(button("Link chore")).toBeDisabled(false);
      play.root.setProps({ route, timeZone: newZone });
      yield* play.expect(Locator.text("Updating event details…")).toExist();
      yield* Deferred.succeed(refreshed, [practice]);
      yield* play.expect(chore).toHaveText(label);
      yield* play.expect(button("Link chore")).toBeDisabled();
      yield* play.click(button("Review latest preparation"));
      yield* play.expect(chore).toHaveText(label);
      yield* play.expect(button("Link chore")).toBeDisabled(false);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
          RefreshCalendar.layer,
          eventEditorLayer,
          SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
          ChangeEventPreparation.toLayer(() => Effect.die("Unexpected preparation change")),
          RefreshEventPreparation.layer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed(calendars)),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(({ timeZone }) =>
            timeZone === oldZone ? Effect.succeed([practice]) : Deferred.await(refreshed),
          ),
          GetDeparturePreparation.toLayer((params) =>
            Effect.succeed(
              PreparationAvailable.make({
                ...revisions,
                canLink: true,
                departure: {
                  ...params,
                  title: practice.event.title,
                  recurrenceKey: practice.id,
                  startInstant: practice.startInstant,
                  departureInstant: `${date}T18:45:00Z`,
                  travelMinutes: 15,
                },
                items: [],
                progress: { pending: 0, done: 0, skipped: 0 },
              }),
            ),
          ),
          ListPreparationChoices.toLayer(() =>
            Effect.succeed(
              PreparationChoicesAvailable.make({
                ...revisions,
                canLink: true,
                choices: [choice],
              }),
            ),
          ),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);

it.effect.each(["day", "week", "agenda"] as const)(
  "keeps the %s schedule actionable after a household time zone change",
  (calendarView) =>
    Effect.gen(function* () {
      const route = AppRoute.Calendar({ search: { ...search, calendarView } });
      const updated = yield* Deferred.make<ReadonlyArray<Occurrence>, CalendarReadFailed>();
      let recovered = false;
      const first = timed("Morning practice", `${date}T16:00:00Z`, `${date}T17:00:00Z`);
      const next = timed("Afternoon practice", `${date}T18:00:00Z`, `${date}T19:00:00Z`);

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route, timeZone: "UTC" });
        yield* play.expect(button(/^(?!Resize ).*Morning practice/u)).toExist();
        yield* play.click(
          calendarView === "agenda"
            ? dayOpener
            : button(calendarDateLabel(date, Intl.DateTimeFormat().resolvedOptions().locale)),
        );
        yield* play
          .expect(Locator.inside(dayDialog, Locator.text("1 scheduled · 0 all day")))
          .toExist();
        play.root.setProps({ route, timeZone: "America/New_York" });
        const empty = Locator.inside(dayDialog, Locator.text("No events scheduled."));
        yield* play.expect(empty).toBeAbsent();
        yield* play.expect(Locator.inside(dayDialog, Locator.text("Updating schedule…"))).toExist();
        yield* Deferred.fail(updated, new CalendarReadFailed());
        const retry = Locator.inside(dayDialog, button("Retry schedule"));
        yield* play.expect(retry).toExist();
        yield* play.expect(empty).toBeAbsent();
        recovered = true;
        yield* play.click(retry);
        yield* play
          .expect(Locator.inside(dayDialog, Locator.text("1 scheduled · 0 all day")))
          .toExist();

        if (calendarView === "agenda") {
          yield* play.click(Locator.inside(dayDialog, button("Close")));
          yield* play
            .expect(HtmlLocator.role("region", { name: "Calendar agenda" }))
            .toHaveAttributes({ "data-final-focus": /\S/u });
          yield* play.click(dayOpener);
          play.root.setProps({ route, timeZone: "Asia/Tokyo" });
          yield* play.expect(dayDialog).toBeAbsent();
          yield* play
            .expect(HtmlLocator.role("region", { name: "Calendar agenda" }))
            .toHaveAttributes({ "data-final-focus": /\S/u });

          return;
        }

        play.root.setProps({ route, timeZone: "Asia/Tokyo" });
        yield* play.expect(empty).toExist();
        play.root.setProps({ route, timeZone: "America/New_York" });
        const listed = Locator.inside(dayDialog, button("Afternoon practice"));
        yield* play
          .expect(listed)
          .toHaveAttribute(
            "aria-description",
            /\u20661:00\u00a0PM – 2:00\u00a0PM\u2069 · \u2068Ada\u2069/u,
          );
        yield* play.click(listed);

        const close = Locator.inside(
          HtmlLocator.role("dialog", { name: "Afternoon practice" }),
          button("Close"),
        );

        yield* play.expect(close).toBeFocused();
        yield* play.click(close);
        yield* play
          .expect(HtmlLocator.role("region", { name: `Calendar ${calendarView}` }))
          .toHaveAttributes({ "data-final-focus": /\S/u });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
            RefreshCalendar.layer,
            editorLayer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(({ timeZone }) =>
              timeZone === "UTC"
                ? Effect.succeed([first])
                : timeZone === "Asia/Tokyo"
                  ? Effect.succeed([])
                  : recovered
                    ? Effect.succeed([next])
                    : Deferred.await(updated),
            ),
          ),
        ),
      );
    }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
);

it.effect.each(["before", "after"] as const)(
  "keeps a picked time and typed day when the checklist read fails %s the pick",
  (order) =>
    Effect.gen(function* () {
      const occurrence = eventOn("Swimming", date, "family");
      const stored = { value: { event: occurrence.event, overrides: [] }, version: "1" };
      const reading = yield* Deferred.make<never, CalendarReadFailed>();
      const saved: Array<{ readonly day: string; readonly clock: string }> = [];
      let reachable = false;
      const route = AppRoute.Calendar({ search: { ...search, calendarView: "day" } });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutedCalendar, { route });
        const review = HtmlLocator.role("dialog", { name: "Move event" });
        const day = Locator.inside(review, HtmlLocator.role("textbox", { name: "New start date" }));
        const time = Locator.inside(review, button(/^New start time /u));
        const save = Locator.inside(review, button("Save change"));
        const unread = Locator.text("Couldn’t check the event and checklist.");
        const fail = Deferred.fail(reading, new CalendarReadFailed());

        const choose = (column: string, name: string) =>
          play.click(
            Locator.inside(
              HtmlLocator.role("radiogroup", { name: column }),
              HtmlLocator.role("radio", { name }),
            ),
          );

        yield* play.click(button(/^(?!Resize ).*Swimming/u));
        yield* play.click(button("Move or resize"));
        yield* play.expect(Locator.text("Checking the event and checklist…")).toExist();

        if (order === "before") {
          yield* fail;
          yield* play.expect(unread).toExist();
        }

        yield* play.click(time);
        yield* choose("Hour", "11");
        yield* choose("Minute", "30");
        yield* play.click(button("Done"));
        yield* play.type(day, "12/13/2026");

        if (order === "after") yield* fail;

        yield* play.expect(unread).toExist();
        yield* play.expect(save).toBeDisabled();
        reachable = true;
        yield* play.click(button("Retry review"));
        yield* play.expect(unread).toBeAbsent();
        yield* play.expect(time).toHaveText(/^11:30\s+AM$/u);
        yield* play.expect(day).toHaveValue("12/13/2026");
        yield* play.expect(Locator.text("Dec 13, 2026")).toExist();
        yield* play.expect(Locator.text("11:30\u00a0AM – 12:30\u00a0PM")).toExist();
        yield* play.expect(save).toBeDisabled(false);
        yield* play.click(save);
        yield* play.expect(HtmlLocator.role("dialog", { name: "Schedule saved" })).toExist();
        expect(saved).toMatchObject([{ day: "2026-12-13", clock: "11:30" }]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
            RefreshCalendar.layer,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed(calendars)),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(() => Effect.succeed([occurrence])),
            GetStoredEvent.toLayer(() => Effect.succeed(stored)),
            GetDeparturePreparation.toLayer(() =>
              reachable
                ? Effect.succeed(PreparationUnavailable.make({ reason: "noTravel" }))
                : Deferred.await(reading),
            ),
            SaveScheduleChange.toLayer(({ target }) =>
              Effect.sync(() => {
                saved.push(target);

                return [{ ...stored, version: "2" }];
              }),
            ),
            unusedChores,
            ListPreparationChoices.toLayer(() => Effect.die("Unexpected preparation choices read")),
            ChangeEventPreparation.toLayer(() => Effect.die("Unexpected preparation change")),
            SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation completion")),
            RefreshEventPreparation.layer,
            GetEventTravel.toLayer(() => Effect.fail(new CalendarReadFailed())),
            GetEventReminderException.toLayer(() => Effect.fail(new CalendarReadFailed())),
            SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
            RefreshEventTravel.layer,
            SaveEventTravel.toLayer(() => Effect.die("Unexpected travel write")),
            SaveLocalEvent.toLayer(() => Effect.die("Unexpected editor write")),
            SaveRepeatingEvent.toLayer(() => Effect.die("Unexpected series write")),
            RemoveLocalEvent.toLayer(() => Effect.die("Unexpected event removal")),
          ),
        ),
      );
    }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
);
