import { assert, describe, layer } from "@effect/vitest";
import { calendar, event } from "@fridgedoor/calendar/testing";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import {
  DeparturePreparationStore,
  PreparationLinksFollowReorders,
} from "../../src/departure-preparation/store.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { CalDavCalendars } from "../../src/feeds/caldav-calendars.ts";
import { CalendarService } from "../../src/calendars/service.ts";
import { GoogleCalendars } from "../../src/feeds/google-calendars.ts";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { IcsSubscriptions } from "../../src/feeds/ics-subscriptions.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { makeFakeFeed } from "../fake-ics-feed.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "SQLite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "Postgres", url: pgUrl }]),
];

const services = (url: string) =>
  CalendarService.layer.pipe(
    Layer.provide([IcsSubscriptions.layer, GoogleCalendars.layer, CalDavCalendars.layer]),
    Layer.provide(DeparturePreparationStore.layer),
    Layer.provide(TaskStore.layer),
    Layer.provide(PreparationLinksFollowReorders),
    Layer.provideMerge([HouseholdCalendarStore.layer, MemberStore.layer]),
    Layer.provide([NodeSyncScheduler, IcsFeedPolicyLive, makeFakeFeed().layer]),
    Layer.provideMerge(layerUrl(url, "calendar_service_test_")),
  );

/** Postgres runs share one database, so every test uses fresh IDs. */
const newId = () => SecureRandom.uuidV4Unsafe();

describe.each(databases)("CalendarService ($dialect)", ({ url }) => {
  layer(services(url), { buildPerTest: true })((it) => {
    it.effect("creates, updates and removes a local calendar with its owner", () =>
      Effect.gen(function* () {
        const calendars = yield* CalendarService;
        const householdCalendars = yield* HouseholdCalendarStore;
        const memberStore = yield* MemberStore;
        const family = newId();
        const ada = newId();
        yield* memberStore.create(ada, { name: "Ada", colour: "#336699" });

        const created = yield* calendars.createCalendar({
          value: calendar({ id: family }),
          source: "local",
          ownerId: ada,
        });

        assert.equal((yield* householdCalendars.get(family)).ownerId, ada);

        const updated = yield* calendars.updateCalendar(family, {
          value: calendar({ id: family, name: "Family" }),
          source: "local",
          ownerId: null,
          version: created.version,
        });

        const stored = yield* householdCalendars.get(family);
        assert.equal(stored.ownerId, null);
        assert.equal(stored.value.name, "Family");

        const stale = yield* calendars.removeCalendar(family, created.version).pipe(Effect.flip);
        assert.instanceOf(stale, Conflict);

        yield* calendars.removeCalendar(family, updated.version);

        const missing = yield* householdCalendars.get(family).pipe(Effect.flip);
        assert.equal(missing._tag, "NotFound");
      }),
    );

    it.effect("rejects a path that names a different calendar", () =>
      Effect.gen(function* () {
        const calendars = yield* CalendarService;
        const family = newId();

        const created = yield* calendars.createCalendar({
          value: calendar({ id: family }),
          source: "local",
          ownerId: null,
        });

        const error = yield* calendars
          .updateCalendar(newId(), {
            value: calendar({ id: family }),
            source: "local",
            ownerId: null,
            version: created.version,
          })
          .pipe(Effect.flip);

        assert.equal(error._tag, "InvalidCalendarRequest");
      }),
    );

    it.effect("removes a local one-off event only at its current version", () =>
      Effect.gen(function* () {
        const calendars = yield* CalendarService;
        const store = yield* CalendarStore;
        const family = newId();

        yield* calendars.createCalendar({
          value: calendar({ id: family }),
          source: "local",
          ownerId: null,
        });

        const stored = yield* store.createEvent({
          event: event({ calendarId: family, uid: "dentist" }),
          overrides: [],
        });

        const stale = yield* calendars
          .removeLocalEvent(family, "dentist", { scope: "one-off", version: "stale" })
          .pipe(Effect.flip);

        assert.instanceOf(stale, Conflict);

        yield* calendars.removeLocalEvent(family, "dentist", {
          scope: "one-off",
          version: stored.version,
        });

        const missing = yield* store.getEvent(family, "dentist").pipe(Effect.flip);
        assert.equal(missing._tag, "NotFound");
      }),
    );

    it.effect("reports an unknown calendar as NotFound", () =>
      Effect.gen(function* () {
        const calendars = yield* CalendarService;

        const error = yield* calendars.refreshCalendar(newId()).pipe(Effect.flip);

        assert.instanceOf(error, NotFound);
      }),
    );
  });
});
