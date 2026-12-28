import { SetPreparationCompletion } from "#components/preparation-items";
import { ListCalendars, ListEventOccurrences, CalendarReadFailed } from "#queries/calendar";
import { ListDeparturePreparation } from "#queries/departure-preparation";
import { DinnerReadFailed, GetDinnerDay } from "#queries/dinners";
import { ListMembers, MembersReadFailed } from "#queries/list-members";
import { BoardReadFailed, ListTaskOccurrences } from "#queries/task-board";
import { ListDepartures } from "#queries/travel";
import { expect, it } from "@effect/vitest";
import { recurrenceKey, type Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import type { DinnerDay } from "@fridgedoor/domain/dinners";
import type { VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import { Deferred, Effect, Layer, Queue, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import {
  RefreshToday,
  TodayDashboardNoDeps,
  TodayFilterEvents,
  WriteTodayChore,
} from "../../src/today/today-dashboard.ts";
import { exampleOccurrence, household } from "../tasks/board-fixtures.ts";
import {
  allDay,
  emptyCountdowns,
  emptyDepartures,
  emptyDinner,
  noWeather,
  timed,
} from "./today-fixtures.ts";

const props = { timeZone: "America/Los_Angeles", locale: "en-US", density: "wall" } as const;

const midnight = Date.parse("2026-12-02T08:00:00Z");

const baseCalendar: typeof StoredCalendar.Type = {
  value: { id: "family", name: "Family", colour: "#27634c", timeZone: props.timeZone },
  ownerId: "ada",
  source: "local",
  version: "1",
};

const eventButton = (name: RegExp) => HtmlLocator.role("button", { name });

const checkbox = (name: string | RegExp) => HtmlLocator.role("checkbox", { name });

const person = (name: string) => HtmlLocator.role("radio", { name });

const noChoreWrites = WriteTodayChore.toLayer(() => Effect.die("Unexpected chore write"));

const ControlledToday = Html.component({
  name: "ControlledToday",
  model: Schema.NullOr(Schema.String),
  message: TodayFilterEvents,
}).make({
  init: () => null,
  update: {
    PickedMember: (_, { memberId }) => memberId,
    UnavailableMember: () => null,
  },
  view: (h, memberId) =>
    TodayDashboardNoDeps(h, {
      props: { ...props, memberId: memberId ?? undefined },
      onEmit: {
        PickedMember: TodayFilterEvents.PickedMember,
        UnavailableMember: TodayFilterEvents.UnavailableMember,
      },
    }),
});

const tonightLink = HtmlLocator.role("link", { name: /^Tonight .* Meal planner$/ });

const dinnerVersion = "e0417471-97e1-4307-8b66-9f9c8daa6ad3";

it.effect("refreshes Today on ready and changed household signals", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const changes = yield* Queue.unbounded<"ready" | "changed">();
    const names = ["Ada", "Lee", "June"];
    const titles = ["Pickup", "Library pickup", "Station pickup"];
    const chores = ["Bring in the mail", "Water the plants", "Feed the dog"];

    const dinners: ReadonlyArray<DinnerDay["dinner"]> = [
      null,
      { kind: "text", text: "Leftovers" },
      {
        kind: "meal",
        meal: { id: "bean-tacos", name: "Bean tacos", ingredients: [], version: dinnerVersion },
      },
    ];

    const dinnerLabels = ["No dinner planned", "Leftovers", "Bean tacos"];

    let revision = 0;
    let opened = 0;
    let closed = 0;

    const changeStream = Stream.unwrap(
      Effect.acquireRelease(
        Effect.sync(() => {
          opened++;

          return Stream.fromQueue(changes);
        }),
        () =>
          Effect.sync(() => {
            closed++;
          }),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Pickup$/ })).toExist();

      const heroOwner = (name: string) =>
        Locator.inside(Locator.tag("article"), Locator.text(name, { exact: true }));

      yield* play.expect(heroOwner("Ada")).toExist();
      yield* play.expect(checkbox("Bring in the mail")).toExist();
      yield* play.expect(Locator.text("No dinner planned", { exact: true })).toExist();

      for (const [index, signal] of (["ready", "changed"] as const).entries()) {
        revision = index + 1;
        yield* Queue.offer(changes, signal);
        yield* TestHost.settle;
        yield* play.expect(HtmlLocator.role("heading", { name: titles[revision] })).toExist();
        yield* play.expect(heroOwner(names[revision] ?? "")).toExist();
        yield* play.expect(checkbox(chores[revision] ?? "")).toExist();
        yield* play.expect(Locator.text(dinnerLabels[revision] ?? "", { exact: true })).toExist();
      }

      expect(opened).toBe(1);
      expect(closed).toBe(0);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          GetDinnerDay.toLayer(({ date }) =>
            Effect.sync(() => ({
              date,
              version: dinnerVersion,
              dinner: dinners[revision] ?? null,
            })),
          ),
          noChoreWrites,
          ListTaskOccurrences.toLayer(() =>
            Effect.sync(() => [exampleOccurrence(chores[revision] ?? "")]),
          ),
          Layer.succeed(HouseholdChanges, changeStream),
          ListCalendars.toLayer(() =>
            Effect.sync(() => [{ ...baseCalendar, ownerId: `owner-${revision}` }]),
          ),
          ListMembers.toLayer(() =>
            Effect.sync(() => [
              {
                id: `owner-${revision}`,
                name: names[revision] ?? "",
                colour: "#27634c",
                version: "1",
              },
            ]),
          ),
          ListEventOccurrences.toLayer(() =>
            Effect.sync(() => [
              timed(titles[revision] ?? "", "2026-12-01T18:10:00Z", "2026-12-01T18:30:00Z"),
            ]),
          ),
        ),
      ),
      Effect.scoped,
    );

    expect(closed).toBe(1);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("distinguishes live owner metadata and drops details when a calendar disappears", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    const changes = yield* Queue.unbounded<"changed">();
    const plan = allDay("Library visit", "2026-12-02", "2026-12-03");
    let calendars: ReadonlyArray<typeof StoredCalendar.Type> = [baseCalendar];
    let roster = household;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      const row = eventButton(/Library visit/);
      const dialog = HtmlLocator.role("dialog", { name: "Library visit" });
      const detail = (text: string) => Locator.inside(dialog, Locator.text(text, { exact: true }));
      const refresh = Queue.offer(changes, "changed").pipe(Effect.andThen(TestHost.settle));

      yield* play.click(row);
      yield* play.expect(detail("Ada")).toExist();

      calendars = [{ ...baseCalendar, ownerId: null }];
      yield* refresh;
      yield* play.expect(detail("Unowned")).toExist();
      yield* play.expect(detail("Owner unknown")).toBeAbsent();

      calendars = [baseCalendar];
      roster = household.map((member) => (member.id === "ada" ? { ...member, name: " " } : member));
      yield* refresh;
      yield* play.expect(detail("Owner unknown")).toExist();
      yield* play.expect(detail("Unowned")).toBeAbsent();

      calendars = [];
      yield* refresh;
      yield* play.expect(row).toBeAbsent();
      yield* play.expect(dialog).toBeAbsent();

      calendars = [baseCalendar];
      roster = household;
      yield* refresh;
      yield* play.expect(row).toHaveAttribute("aria-expanded", "false");
      yield* play.expect(dialog).toBeAbsent();

      const dayDialog = HtmlLocator.role("dialog", { name: /^Schedule for Wednesday/ });
      yield* play.click(eventButton(/Wednesday, December 2/));
      yield* play.expect(dayDialog).toExist();
      calendars = [];
      yield* refresh;
      yield* play.expect(dayDialog).toBeAbsent();
      calendars = [baseCalendar];
      yield* refresh;
      yield* play.expect(row).toExist();
      yield* play.expect(dayDialog).toBeAbsent();

      yield* play.click(row);
      yield* play.expect(detail("Ada")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListCalendars.toLayer(() => Effect.sync(() => calendars)),
          ListMembers.toLayer(() => Effect.sync(() => roster)),
          ListEventOccurrences.toLayer(() => Effect.succeed([plan])),
          ListTaskOccurrences.toLayer(() => Effect.succeed([])),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("keeps the latest person's plans and slots when earlier filter reads arrive last", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    const adaPlans = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const maxPlans = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const adaChores = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();
    const maxChores = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();
    const adaPlan = timed("Library visit", "2026-12-02T18:10:00Z", "2026-12-02T18:30:00Z");
    const maxPlan = timed("Swim lesson", "2026-12-02T18:30:00Z", "2026-12-02T19:00:00Z", "pool");

    const packing = exampleOccurrence("Pack bags", {
      completion: "each",
      assignees: ["ada", "max"],
      slots: [
        { memberId: "ada", status: "pending", at: null, completedBy: null },
        { memberId: "max", status: "done", at: null, completedBy: null },
      ],
    });

    const shared = exampleOccurrence("Set the table", { assignees: ["ada", "max"] });
    const reads: Array<string> = [];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ControlledToday, {});
      const adaHero = HtmlLocator.role("heading", { name: "Library visit" });
      const maxHero = HtmlLocator.role("heading", { name: "Swim lesson" });
      const adaSlot = checkbox("Pack bags, Ada");
      const maxSlot = checkbox("Pack bags, Max");

      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(adaHero).toExist();
      yield* play.expect(eventButton(/Swim lesson/)).toExist();
      yield* play.expect(Locator.text("1 of 3 done")).toExist();

      yield* play.click(person("Ada"));
      yield* play.expect(Locator.text("Loading today’s calendar…")).toExist();
      yield* play.expect(adaHero).toBeAbsent();
      yield* play.expect(eventButton(/Swim lesson/)).toBeAbsent();
      yield* play.expect(Locator.text("Loading today’s chores…")).toExist();
      yield* play.expect(adaSlot).toBeAbsent();
      yield* play.expect(maxSlot).toBeAbsent();
      yield* play.expect(Locator.text("1 of 3 done")).toBeAbsent();

      yield* play.click(person("Max"));
      yield* play.expect(person("Max")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(maxHero).toBeAbsent();
      yield* Deferred.succeed(maxPlans, [maxPlan]);
      yield* Deferred.succeed(maxChores, [packing, shared]);
      yield* play.expect(maxHero).toExist();
      yield* play.expect(maxSlot).toHaveAttribute("aria-checked", "true");
      yield* play.expect(checkbox("Set the table, Ada, Max")).toExist();
      yield* play.expect(Locator.text("1 of 2 done")).toExist();

      yield* Deferred.succeed(adaPlans, [adaPlan]);
      yield* Deferred.succeed(adaChores, [packing]);
      yield* TestHost.settle;
      expect(reads).toEqual(
        expect.arrayContaining(["Ada plans completed", "Ada chores completed"]),
      );
      yield* play.expect(adaHero).toBeAbsent();
      yield* play.expect(adaSlot).toBeAbsent();
      yield* play.expect(maxHero).toExist();
      yield* play.expect(maxSlot).toExist();
      yield* play.expect(Locator.text("1 of 2 done")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListCalendars.toLayer(() =>
            Effect.succeed([
              baseCalendar,
              { ...baseCalendar, value: { ...baseCalendar.value, id: "pool" }, ownerId: "max" },
            ]),
          ),
          ListEventOccurrences.toLayer(({ members }) => {
            if (members === undefined) return Effect.succeed([adaPlan, maxPlan]);

            if (members[0] === "max") {
              expect(members).toEqual(["max"]);

              return Deferred.await(maxPlans);
            }

            expect(members).toEqual(["ada"]);

            return Deferred.await(adaPlans).pipe(
              Effect.tap(() => Effect.sync(() => reads.push("Ada plans completed"))),
              Effect.uninterruptible,
            );
          }),
          ListTaskOccurrences.toLayer(({ members }) => {
            if (members === undefined) return Effect.succeed([packing, shared]);

            if (members[0] === "max") {
              expect(members).toEqual(["max"]);

              return Deferred.await(maxChores);
            }

            expect(members).toEqual(["ada"]);

            return Deferred.await(adaChores).pipe(
              Effect.tap(() => Effect.sync(() => reads.push("Ada chores completed"))),
              Effect.uninterruptible,
            );
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("falls back to Everyone when the selected member disappears on refresh", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    const changes = yield* Queue.unbounded<"changed">();
    const everyonePlans = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const everyoneChores = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();
    const adaPlan = timed("Library visit", "2026-12-02T18:10:00Z", "2026-12-02T18:30:00Z");

    const adaChore = exampleOccurrence("Pack lunch", {
      completion: "each",
      assignees: ["ada"],
      slots: [{ memberId: "ada", status: "done", at: null, completedBy: null }],
    });

    let roster = household;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ControlledToday, {});
      const hero = HtmlLocator.role("heading", { name: "Library visit" });
      const packed = checkbox("Pack lunch, Ada");

      yield* play.expect(hero).toExist();
      yield* play.expect(packed).toExist();
      yield* play.click(person("Ada"));
      yield* play.expect(hero).toExist();
      yield* play.expect(packed).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "View event details" }));
      const dialog = HtmlLocator.role("dialog", { name: "Library visit" });

      yield* play.expect(dialog).toExist();

      roster = household.filter(({ id }) => id !== "ada");
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(dialog).toBeAbsent();
      yield* play.expect(person("Ada")).toBeAbsent();
      yield* play.expect(hero).toBeAbsent();
      yield* play.expect(packed).toBeAbsent();
      yield* play.expect(Locator.text("1 of 1 done")).toBeAbsent();

      yield* Deferred.succeed(everyonePlans, []);
      yield* Deferred.succeed(everyoneChores, [exampleOccurrence("Pack lunch")]);
      yield* play.expect(hero).toBeAbsent();
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
      yield* play.expect(checkbox("Pack lunch")).toExist();
      yield* play.expect(Locator.text("0 of 1 done")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListMembers.toLayer(() => Effect.sync(() => roster)),
          ListCalendars.toLayer(() => Effect.succeed([baseCalendar])),
          ListEventOccurrences.toLayer(({ members }) =>
            Effect.suspend(() =>
              roster === household || members !== undefined
                ? Effect.succeed([adaPlan])
                : Deferred.await(everyonePlans),
            ),
          ),
          ListTaskOccurrences.toLayer(({ members }) =>
            Effect.suspend(() =>
              roster === household || members !== undefined
                ? Effect.succeed([adaChore])
                : Deferred.await(everyoneChores),
            ),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("drops the old day at midnight and ignores its late in-flight refresh", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight - 1000);
    const changes = yield* Queue.unbounded<"changed">();
    const older = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const newer = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const oldChoresRefresh = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();
    const newChores = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();
    const oldDinnerRefresh = yield* Deferred.make<DinnerDay>();
    const newDinner = yield* Deferred.make<DinnerDay>();
    const continued = allDay("Old calendar entry", "2026-12-01", "2026-12-03");
    const stale = allDay("Stale refresh", "2026-12-01", "2026-12-03");
    const fresh = allDay("New calendar entry", "2026-12-02", "2026-12-03");
    let oldReads = 0;
    let oldChoreReads = 0;
    let oldDinnerReads = 0;
    let oldFinished = false;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(eventButton(/Old calendar entry/)).toExist();
      yield* play.expect(checkbox("Pack lunch")).toExist();
      yield* play.expect(tonightLink).toHaveText(/Yesterday’s pie/);
      yield* play
        .expect(tonightLink)
        .toHaveAttribute("href", "/meals?density=wall&date=2026-12-01");
      yield* play.click(eventButton(/Old calendar entry/));
      const eventDialog = HtmlLocator.role("dialog", { name: "Old calendar entry" });
      yield* play.expect(eventDialog).toHaveText(/Dec 1\s*–\s*2, 2026/u);
      yield* play
        .expect(Locator.inside(eventDialog, Locator.text("All day", { exact: true })))
        .toExist();
      yield* play
        .expect(Locator.inside(eventDialog, Locator.text("Unowned", { exact: true })))
        .toExist();
      yield* play
        .expect(Locator.inside(eventDialog, Locator.text("Family", { exact: true })))
        .toExist();
      yield* play.expect(Locator.inside(eventDialog, HtmlLocator.role("button"))).toHaveCount(1);
      yield* play.click(HtmlLocator.role("button", { name: "Close" }));
      yield* play.expect(eventDialog).toBeAbsent();
      yield* play.click(eventButton(/Tuesday, December 1/));
      const dayDialog = HtmlLocator.role("dialog", { name: /^Schedule for Tuesday/ });
      yield* play
        .expect(Locator.inside(dayDialog, Locator.text("1 scheduled · 1 all day")))
        .toExist();
      yield* Queue.offer(changes, "changed");
      yield* TestHost.settle;
      expect(oldReads).toBe(2);
      expect(oldChoreReads).toBe(2);
      expect(oldDinnerReads).toBe(2);

      yield* TestClock.adjust(1000);
      yield* play.expect(dayDialog).toBeAbsent();
      yield* play.expect(Locator.text("Loading today’s calendar…")).toExist();
      yield* play.expect(eventButton(/Old calendar entry/)).toBeAbsent();
      yield* play.expect(Locator.text("Loading today’s chores…")).toExist();
      yield* play.expect(checkbox("Pack lunch")).toBeAbsent();
      yield* play.expect(tonightLink).toHaveText(/Loading dinner/);
      yield* play
        .expect(tonightLink)
        .toHaveAttribute("href", "/meals?density=wall&date=2026-12-02");

      yield* Deferred.succeed(newer, [fresh]);
      yield* Deferred.succeed(newChores, [
        exampleOccurrence("Set the table", { day: "2026-12-02" }),
      ]);
      yield* Deferred.succeed(newDinner, {
        date: "2026-12-02",
        version: dinnerVersion,
        dinner: { kind: "text", text: "Today’s soup" },
      });
      yield* play.expect(eventButton(/New calendar entry/)).toExist();
      yield* Deferred.succeed(older, [stale]);
      yield* Deferred.succeed(oldChoresRefresh, [exampleOccurrence("Stale chore refresh")]);
      yield* Deferred.succeed(oldDinnerRefresh, {
        date: "2026-12-01",
        version: dinnerVersion,
        dinner: { kind: "text", text: "Stale dinner refresh" },
      });
      yield* TestHost.settle;
      expect(oldFinished).toBe(true);
      yield* play.expect(eventButton(/New calendar entry/)).toExist();
      yield* play.expect(eventButton(/Stale refresh/)).toBeAbsent();
      yield* play.expect(checkbox("Set the table")).toExist();
      yield* play.expect(checkbox("Stale chore refresh")).toBeAbsent();
      yield* play.expect(tonightLink).toHaveText(/Today’s soup/);

      yield* TestHost.setVisible(false);
      yield* play.expect(tonightLink).toBeAbsent();
      yield* TestClock.adjust("24 hours");
      yield* TestHost.setVisible(true);
      yield* play
        .expect(tonightLink)
        .toHaveAttribute("href", "/meals?density=wall&date=2026-12-03");
      yield* play.expect(tonightLink).toHaveText(/No dinner planned/);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          GetDinnerDay.toLayer(({ date }) => {
            if (date === "2026-12-02") return Deferred.await(newDinner);

            if (date === "2026-12-03") return Effect.succeed({ date, version: null, dinner: null });

            return Effect.suspend(() => {
              oldDinnerReads++;

              return oldDinnerReads === 1
                ? Effect.succeed({
                    date,
                    version: dinnerVersion,
                    dinner: { kind: "text", text: "Yesterday’s pie" },
                  })
                : Deferred.await(oldDinnerRefresh);
            });
          }),
          noChoreWrites,
          ListTaskOccurrences.toLayer(({ from, to, timeZone }) => {
            expect(timeZone).toBe(props.timeZone);

            if (from === "2026-12-03T08:00:00Z") return Effect.succeed([]);

            if (from === "2026-12-02T08:00:00Z") {
              expect(to).toBe("2026-12-03T08:00:00Z");

              return Deferred.await(newChores);
            }

            expect(from).toBe("2026-12-01T08:00:00Z");
            expect(to).toBe("2026-12-02T08:00:00Z");

            return Effect.suspend(() => {
              oldChoreReads++;

              return oldChoreReads === 1
                ? Effect.succeed([exampleOccurrence("Pack lunch")])
                : Deferred.await(oldChoresRefresh);
            });
          }),
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListCalendars.toLayer(() =>
            Effect.succeed([{ ...baseCalendar, ownerId: null, source: "ics" }]),
          ),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(({ from }) => {
            if (from === "2026-12-02T08:00:00Z") return Deferred.await(newer);

            return Effect.suspend(() => {
              oldReads++;

              return oldReads === 1
                ? Effect.succeed([continued])
                : Deferred.await(older).pipe(
                    Effect.tap(() =>
                      Effect.sync(() => {
                        oldFinished = true;
                      }),
                    ),
                  );
            });
          }),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "keeps the last dinner through a failed refresh and retries on the next visible minute",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight);
      const changes = yield* Queue.unbounded<"changed">();
      let reads = 0;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TodayDashboardNoDeps, {
          timeZone: props.timeZone,
          locale: props.locale,
        });

        yield* play.expect(tonightLink).toHaveAttribute("href", "/meals?date=2026-12-02");
        yield* play.expect(tonightLink).toHaveText(/Soup/);
        yield* Queue.offer(changes, "changed");
        yield* TestHost.settle;
        expect(reads).toBe(2);
        yield* play.expect(tonightLink).toHaveText(/Soup/);
        yield* TestClock.adjust("1 minute");
        yield* TestHost.settle;
        yield* play.expect(tonightLink).toHaveText(/Tacos/);
        yield* play.expect(Locator.text("Couldn’t refresh dinner")).toBeAbsent();
        yield* TestClock.adjust("1 minute");
        expect(reads).toBe(3);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            RefreshToday.layer,
            emptyDepartures,
            noWeather,
            emptyCountdowns,
            noChoreWrites,
            GetDinnerDay.toLayer(({ date }) =>
              Effect.suspend(() => {
                reads++;

                return reads === 2
                  ? Effect.fail(new DinnerReadFailed())
                  : Effect.succeed({
                      date,
                      version: dinnerVersion,
                      dinner: { kind: "text" as const, text: reads === 1 ? "Soup" : "Tacos" },
                    });
              }),
            ),
            ListTaskOccurrences.toLayer(() => Effect.succeed([])),
            Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
            ListCalendars.toLayer(() => Effect.succeed([])),
            ListMembers.toLayer(() => Effect.succeed([])),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("shows the load failure and retries to an empty day", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    let unavailable = true;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(HtmlLocator.role("alert")).toHaveText("Couldn’t load today’s calendar.");
      yield* play.expect(checkbox("Wash towels")).toExist();
      unavailable = false;
      yield* play.click(HtmlLocator.role("button", { name: "Retry calendar" }));
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
      yield* play.expect(HtmlLocator.role("radiogroup", { name: "Filter by person" })).toBeAbsent();
      yield* play.expect(checkbox("Wash towels")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          ListTaskOccurrences.toLayer(() => Effect.succeed([exampleOccurrence("Wash towels")])),
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(() =>
            Effect.suspend(() =>
              unavailable ? Effect.fail(new CalendarReadFailed()) : Effect.succeed([]),
            ),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "keeps the focused slot pending until the write refetches and lets a failed toggle retry",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight);
      const failedWrite = yield* Deferred.make<void, "unavailable">();
      const savedRead = yield* Deferred.make<ReadonlyArray<VersionedTaskOccurrence>>();

      const initial = exampleOccurrence("Pack lunches", {
        day: "2026-12-02",
        partOfDay: "morning",
        completion: "each",
        assignees: ["ada", "max"],
        slots: [
          { memberId: "ada", status: "pending", at: null, completedBy: null },
          { memberId: "max", status: "skipped", at: null, completedBy: null },
        ],
      });

      const saved = {
        ...initial,
        slots: initial.slots.map((slot) =>
          slot.memberId === "ada" ? { ...slot, status: "done" as const } : slot,
        ),
      };

      const other = exampleOccurrence("Make the bed", {
        slots: [{ memberId: null, status: "missed", at: null, completedBy: null }],
      });

      let writes = 0;
      let refetch = false;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ControlledToday, {});
        const ada = checkbox(/^Pack lunches, Ada · Morning(?:, Saving…)?$/u);

        const checked = (value: boolean) =>
          Locator.and(ada, Locator.attr("aria-checked", String(value)));

        const saving = Locator.and(ada, Locator.attr("aria-label", /, Saving…$/u));

        yield* play.expect(checked(false)).toExist();
        yield* play.expect(checkbox(/^Pack lunches, Max · Morning(?:, Saving…)?$/u)).toBeDisabled();
        yield* play.expect(checkbox("Make the bed")).toBeDisabled();
        yield* play.click(ada);
        yield* play.expect(saving).toExist();
        yield* play.click(ada);
        expect(writes).toBe(1);
        yield* play.expect(ada).toBeFocused();

        yield* play.click(person("Max"));
        yield* play.expect(ada).toBeAbsent();
        yield* play.expect(checkbox(/^Pack lunches, Max · Morning(?:, Saving…)?$/u)).toBeDisabled();
        yield* play.click(person("Everyone"));
        yield* play.expect(saving).toExist();
        yield* play.click(ada);
        expect(writes).toBe(1);

        yield* Deferred.fail(failedWrite, "unavailable");
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Couldn’t confirm the chore change. Check its status before trying again.");
        yield* play.expect(checked(false)).toExist();
        yield* play.expect(ada).toBeFocused();

        yield* play.click(ada);
        yield* play.expect(saving).toExist();
        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        yield* Deferred.succeed(savedRead, [saved, other]);
        yield* play.expect(checked(true)).toExist();
        yield* play.expect(saving).toBeAbsent();
        yield* play.expect(ada).toBeFocused();
        yield* play.expect(Locator.text("1 of 3 done")).toExist();

        yield* play.click(ada);
        yield* play.expect(checked(false)).toExist();
        yield* play.expect(ada).toBeFocused();
        yield* play.expect(Locator.text("0 of 3 done")).toExist();
        expect(writes).toBe(3);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            RefreshToday.layer,
            emptyDepartures,
            noWeather,
            emptyCountdowns,
            emptyDinner,
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed([])),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
            ListTaskOccurrences.toLayer(() =>
              Effect.suspend(() =>
                refetch ? Deferred.await(savedRead) : Effect.succeed([initial, other]),
              ),
            ),
            WriteTodayChore.toLayer(({ target, status, timeZone }) =>
              Effect.suspend(() => {
                expect(target).toEqual({
                  taskId: initial.taskId,
                  occurrenceKey: "once",
                  partOfDay: "morning",
                  memberId: "ada",
                });
                expect(timeZone).toBe(props.timeZone);
                writes++;
                expect(status).toBe(writes === 3 ? "undo" : "done");
                refetch = writes === 2;

                return writes === 1 ? Deferred.await(failedWrite) : Effect.void;
              }),
            ),
            TestHost.layer(),
          ),
        ),
      );
    }),
);

it.effect("refreshes a deadline with the Today clock and keeps rows on a failed refresh", () =>
  Effect.gen(function* () {
    const due = midnight + 60_000;
    yield* TestClock.setTime(due - 1000);

    const chores = [
      exampleOccurrence("Put out the bins", {
        day: "2026-12-02",
        dueInstant: new Date(due).toISOString(),
      }),
      exampleOccurrence("Take out the recycling", {
        day: "2026-12-02",
        dueInstant: new Date(due + 60_000).toISOString(),
      }),
    ];

    let reads = 0;
    let unavailable = false;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      const row = checkbox(/^Put out the bins(?:, Late)?$/u);
      const late = checkbox("Put out the bins, Late");
      yield* play.expect(checkbox("Put out the bins")).toExist();
      yield* play.focus(row);

      yield* TestClock.adjust(1000);
      yield* play.expect(late).toExist();
      yield* play.expect(row).toBeFocused();
      expect(reads).toBe(2);

      unavailable = true;
      yield* TestClock.adjust(60_000);
      expect(reads).toBe(3);
      yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
      yield* play.expect(Locator.and(late, Locator.attr("aria-readonly", "true"))).toExist();
      yield* play.expect(row).toBeFocused();
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
      yield* play.click(row);

      unavailable = false;
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
      yield* play.expect(late).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ListTaskOccurrences.toLayer(() =>
            Effect.suspend(() => {
              reads++;

              return unavailable
                ? Effect.fail(new BoardReadFailed())
                : Effect.succeed(
                    chores.map((chore, index) => ({
                      ...chore,
                      slots: chore.slots.map((slot) => ({
                        ...slot,
                        status: reads > index + 1 ? "late" : "pending",
                      })),
                    })),
                  );
            }),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

for (const change of ["member", "day"]) {
  it.effect(`enables fresh chores after a ${change} change during an overdue refresh`, () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 10_000);
      const writes: Array<string> = [];
      const changes = yield* Queue.unbounded<"changed">();
      let stalled = false;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ControlledToday, {});
        const first = checkbox("Pack lunch");
        const second = checkbox("Wash fruit");

        yield* play.click(first);
        yield* TestClock.adjust("9 seconds");
        yield* play
          .expect(first)
          .toHaveAttributes({ "aria-disabled": "true", "aria-readonly": "true" });
        yield* play.click(first);
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Chore saved/);
        expect(writes).toEqual(["Pack lunch"]);

        if (change === "member") yield* play.click(person("Ada"));
        else yield* TestClock.adjust("1 second");

        yield* play.expect(Locator.and(second, Locator.attr("aria-disabled", "true"))).toBeAbsent();
        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        stalled = true;
        yield* Queue.offer(changes, "changed");
        yield* TestHost.settle;
        yield* play.expect(Locator.and(second, Locator.attr("aria-disabled", "true"))).toBeAbsent();
        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        yield* play.click(second);
        expect(writes).toEqual(["Pack lunch", "Wash fruit"]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            RefreshToday.layer,
            emptyDepartures,
            noWeather,
            emptyCountdowns,
            emptyDinner,
            WriteTodayChore.toLayer(({ target }) =>
              Effect.sync(() => {
                writes.push(target.taskId);
              }),
            ),
            Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
            ListCalendars.toLayer(() => Effect.succeed([])),
            ListMembers.toLayer(() => Effect.succeed(household)),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
            ListTaskOccurrences.toLayer(({ from, members }) => {
              const fresh = from === "2026-12-02T08:00:00Z" || members?.includes("ada");

              return stalled || (!fresh && writes.length > 0)
                ? Effect.never
                : Effect.succeed([
                    exampleOccurrence(fresh ? "Wash fruit" : "Pack lunch", {
                      day: from.slice(0, 10),
                    }),
                  ]);
            }),
          ),
        ),
      );
    }),
  );
}

it.effect("keeps personal chores read-only until the member retry restores their actor", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);

    const personal = exampleOccurrence("Pack lunches", {
      completion: "each",
      assignees: ["ada"],
      slots: [{ memberId: "ada", status: "pending", at: null, completedBy: null }],
    });

    const writes: Array<string | null> = [];
    let available = false;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      const locked = checkbox("Pack lunches, Assignee 1");

      yield* play
        .expect(locked)
        .toHaveAttributes({ "aria-disabled": "true", "aria-readonly": "true" });
      yield* play.click(locked);
      expect(writes).toEqual([]);

      yield* play.click(checkbox(/^Water the plants(?:, Saving…)?$/u));
      expect(writes).toEqual([null]);

      available = true;
      yield* play.click(HtmlLocator.role("button", { name: "Retry members" }));
      const restored = checkbox("Pack lunches, Ada");

      yield* play.expect(restored).toBeDisabled(false);
      yield* play.click(restored);
      expect(writes).toEqual([null, "1"]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          WriteTodayChore.toLayer(({ observed }) =>
            Effect.sync(() => {
              writes.push(observed.actorVersion);
            }),
          ),
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() =>
            Effect.suspend(() =>
              available ? Effect.succeed(household) : Effect.fail(new MembersReadFailed()),
            ),
          ),
          ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ListTaskOccurrences.toLayer(() =>
            Effect.succeed([personal, exampleOccurrence("Water the plants")]),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("accepts a second slot while the first write's refresh is still pending", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    const refetched = yield* Deferred.make<void>();

    const chore = exampleOccurrence("Pack lunches", {
      partOfDay: "morning",
      completion: "each",
      assignees: ["ada", "max"],
      slots: [
        { memberId: "ada", status: "pending", at: null, completedBy: null },
        { memberId: "max", status: "pending", at: null, completedBy: null },
      ],
    });

    const other = exampleOccurrence("Water the plants");
    const writes: Array<string | null | undefined> = [];
    let reads = 0;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      const first = checkbox(/^Pack lunches, Ada · Morning(?:, Saving…)?$/u);
      const second = checkbox(/^Pack lunches, Max · Morning(?:, Saving…)?$/u);
      const saving = Locator.attr("aria-label", /, Saving…$/u);

      yield* play.click(first);
      expect(reads).toBe(2);
      expect(writes).toEqual(["ada"]);
      yield* play.expect(first).toHaveAttributes({
        "aria-label": "Pack lunches, Ada · Morning, Saving…",
        "aria-disabled": "true",
        "aria-readonly": "true",
      });
      yield* play.expect(first).toBeFocused();
      yield* TestClock.adjust("6 seconds");
      yield* play.expect(Locator.and(first, saving)).toExist();
      yield* play.click(first);
      expect(writes).toEqual(["ada"]);

      yield* play.expect(second).toBeDisabled(false);
      yield* play.click(second);
      expect(writes).toEqual(["ada", "max"]);
      yield* play.expect(Locator.and(first, saving)).toExist();
      yield* play.expect(Locator.and(second, saving)).toExist();
      yield* play.expect(second).toBeFocused();

      yield* Deferred.succeed(refetched, undefined);
      yield* play.expect(first).toBeChecked();
      yield* play.expect(second).toBeChecked();
      yield* play.expect(saving).toBeAbsent();
      yield* play.expect(second).toBeFocused();
      yield* play.expect(Locator.text("2 of 3 done")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          emptyDepartures,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          WriteTodayChore.toLayer(({ target }) =>
            Effect.sync(() => {
              writes.push(target.memberId);
            }),
          ),
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(() => Effect.succeed([])),
          ListTaskOccurrences.toLayer(() =>
            Effect.suspend(() => {
              reads++;

              return reads === 1
                ? Effect.succeed([chore, other])
                : Deferred.await(refetched).pipe(
                    Effect.map(() => [
                      {
                        ...chore,
                        slots: chore.slots.map((slot) => ({
                          ...slot,
                          status: writes.includes(slot.memberId) ? ("done" as const) : slot.status,
                        })),
                      },
                      other,
                    ]),
                  );
            }),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "clears yesterday’s write feedback and ignores a write failure arriving after midnight",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(midnight - 1000);
      const lastNight = yield* Deferred.make<void, "conflict">();
      const carry = exampleOccurrence("Water the plants");
      const old = exampleOccurrence("Pack lunches");
      const error = HtmlLocator.role("alert");
      const carryToggle = checkbox(/^Water the plants(?:, Saving…)?$/u);
      const saving = Locator.and(carryToggle, Locator.attr("aria-label", /, Saving…$/u));
      const failure = "Couldn’t confirm the chore change. Check its status before trying again.";

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
        yield* play.click(checkbox("Pack lunches"));
        yield* play.expect(error).toHaveText(failure);
        yield* play.click(carryToggle);
        yield* play.expect(saving).toExist();

        yield* TestClock.adjust(1000);
        yield* play.expect(checkbox("Pack lunches")).toBeAbsent();
        yield* play.expect(error).toBeAbsent();
        yield* play.expect(saving).toExist();
        yield* play.focus(carryToggle);

        yield* Deferred.fail(lastNight, "conflict");
        yield* play.expect(saving).toBeAbsent();
        yield* play.expect(error).toBeAbsent();
        yield* play.expect(carryToggle).toBeFocused();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            RefreshToday.layer,
            emptyDepartures,
            noWeather,
            emptyCountdowns,
            emptyDinner,
            WriteTodayChore.toLayer(({ target }) =>
              target.taskId === carry.taskId
                ? Deferred.await(lastNight)
                : Effect.fail("unavailable" as const),
            ),
            Layer.succeed(HouseholdChanges, Stream.never),
            ListCalendars.toLayer(() => Effect.succeed([])),
            ListMembers.toLayer(() => Effect.succeed([])),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
            ListTaskOccurrences.toLayer(({ from }) =>
              Effect.succeed(from === "2026-12-02T08:00:00Z" ? [carry] : [old, carry]),
            ),
            TestHost.layer(),
          ),
        ),
      );
    }),
);

it.effect("distinguishes an open preparation checklist loading, failing, and leaving Today", () =>
  Effect.gen(function* () {
    const now = Date.parse("2026-12-01T23:59:00Z");
    const departureInstant = "2026-12-02T00:01:00Z";
    const occurrence = timed("Swim", "2026-12-02T00:16:00Z", "2026-12-02T01:00:00Z");

    const departure = {
      occurrence,
      departureInstant,
      travelMinutes: 15,
      eventVersion: "event-1",
      travelVersion: "travel-1",
    };

    const checklist = {
      eventVersion: departure.eventVersion,
      travelVersion: departure.travelVersion,
      departure: {
        calendarId: occurrence.event.calendarId,
        uid: occurrence.uid,
        title: occurrence.event.title,
        startInstant: occurrence.startInstant,
        departureInstant,
        travelMinutes: departure.travelMinutes,
        recurrenceKey: recurrenceKey(occurrence.recurrenceId),
      },
      items: [],
      progress: { pending: 0, done: 0, skipped: 0 },
    };

    const failedRead = yield* Deferred.make<never, CalendarReadFailed>();
    const reload = HtmlLocator.role("button", { name: "Reload checklist" });

    yield* TestClock.setTime(now);
    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);

      yield* play.click(HtmlLocator.role("button", { name: "Prep: 0/0 done" }));
      yield* play.expect(Locator.text("No preparation chores linked.")).toExist();
      play.root.setProps({ ...props, timeZone: "America/New_York" });
      yield* play.expect(Locator.text("Loading preparation…")).toExist();
      yield* play.expect(reload).toBeAbsent();

      yield* Deferred.fail(failedRead, new CalendarReadFailed());
      yield* play.expect(Locator.text("Couldn’t refresh preparation.")).toExist();
      yield* play.expect(reload).toExist();

      play.root.setProps({ ...props, timeZone: "UTC" });
      yield* play.expect(Locator.text("This checklist is no longer available on Today.")).toExist();
      yield* play.expect(reload).toBeAbsent();

      yield* TestClock.adjust("2 minutes");
      yield* play.expect(Locator.text("The leave-by time has passed.")).toExist();
      yield* play.expect(reload).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestHost.layer(),
          RefreshToday.layer,
          noWeather,
          emptyCountdowns,
          emptyDinner,
          noChoreWrites,
          SetPreparationCompletion.toLayer(() => Effect.die("Unexpected preparation write")),
          ListDepartures.toLayer(({ timeZone }) =>
            Effect.succeed(timeZone === "UTC" ? [] : [departure]),
          ),
          ListDeparturePreparation.toLayer(({ timeZone }) =>
            timeZone === props.timeZone ? Effect.succeed([checklist]) : Deferred.await(failedRead),
          ),
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([baseCalendar])),
          ListMembers.toLayer(() => Effect.succeed(household)),
          ListEventOccurrences.toLayer(() => Effect.succeed([occurrence])),
          ListTaskOccurrences.toLayer(() => Effect.succeed([])),
        ),
      ),
    );
  }),
);
