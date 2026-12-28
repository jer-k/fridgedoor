import { expect, it } from "@effect/vitest";
import type { Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import {
  HouseholdTimeZoneMismatch,
  type HouseholdTimeZone,
} from "@fridgedoor/domain/household-time-zone";
import type { KitchenTimerList } from "@fridgedoor/domain/kitchen-timers";
import type { VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import {
  weatherAttribution,
  type HouseholdWeather,
  type WeatherSettings,
} from "@fridgedoor/domain/weather";
import { Deferred, Effect, Layer, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AppNoDeps } from "../../src/app.ts";
import { AppRoute } from "../../src/routes.ts";
import { exampleOccurrence, household } from "../tasks/board-fixtures.ts";
import { allDay, timed } from "../today/today-fixtures.ts";

const person = (name: string) => HtmlLocator.role("radio", { name });

const chore = (name: string) => HtmlLocator.role("checkbox", { name });

const today = "/today?view=by-person&density=wall";

const extras = "&utm_source=fridge#plans";

function todayHttp(
  readMembers: Effect.Effect<typeof household, "unavailable">,
  readOccurrences: (members: ReadonlyArray<string>) => void,
  {
    changes = Stream.never,
    schedule,
    readSettings = () => ({ version: 0, unit: "celsius", location: null, canConfigure: false }),
    readWeather,
    readDepartures,
    readTimeZone = Effect.succeed({ timeZone: null, version: 0 }),
    writeChore,
    readTimers,
    readPreparation,
    openedChanges,
  }: {
    readonly changes?: Stream.Stream<Uint8Array>;
    readonly readSettings?: () => typeof WeatherSettings.Type;
    readonly readWeather?: () => typeof HouseholdWeather.Type;
    readonly readTimeZone?: Effect.Effect<HouseholdTimeZone | null>;
    readonly writeChore?: (timeZone: string | null) => Effect.Effect<Response>;
    readonly readDepartures?: (members: ReadonlyArray<string>) => void;
    readonly readTimers?: () => Effect.Effect<typeof KitchenTimerList.Type> | void;
    readonly readPreparation?: (members: ReadonlyArray<string>) => void;
    readonly openedChanges?: () => void;
    readonly schedule?: {
      readonly calendar: typeof StoredCalendar.Type;
      readonly occurrences: ReadonlyArray<Occurrence>;
    };
  } = {},
) {
  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const members = url.searchParams.getAll("members");

      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      if (url.pathname.startsWith("/api/dinners/")) {
        const date = url.pathname.slice("/api/dinners/".length);

        return respond(Response.json({ date, version: null, dinner: null }));
      }

      if (request.method === "GET" && url.pathname === "/api/departures") {
        readDepartures?.(members);

        return respond(Response.json([]));
      }

      if (request.method === "GET" && url.pathname === "/api/kitchen-timers" && url.search === "") {
        const result = yield* readTimers?.() ?? Effect.succeed({ serverNowMs: 0, timers: [] });

        return respond(Response.json(result));
      }

      if (request.method === "GET" && url.pathname === "/api/departure-preparation") {
        const assignees = url.searchParams.getAll("assignees");
        expect(assignees).toEqual(members);
        readPreparation?.(members);

        return respond(Response.json([]));
      }

      switch (url.pathname) {
        case "/api/changes": {
          openedChanges?.();
          const body = yield* Stream.toReadableStreamEffect(changes);

          return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
        }

        case "/api/household/time-zone": {
          const zone = yield* readTimeZone;

          return respond(zone === null ? new Response(null, { status: 503 }) : Response.json(zone));
        }

        case "/api/members":
          return yield* Effect.match(readMembers, {
            onFailure: () => respond(new Response(null, { status: 503 })),
            onSuccess: (members) => respond(Response.json(members)),
          });
        case "/api/weather/settings":
          return respond(Response.json(readSettings()));
        case "/api/weather":
          if (readWeather === undefined) return yield* Effect.die("Unexpected forecast request");

          return respond(Response.json(readWeather()));
        case "/api/announcements":
        case "/api/countdowns":
          return respond(Response.json([]));
        case "/api/calendars":
          return respond(Response.json(schedule === undefined ? [] : [schedule.calendar]));
        case "/api/occurrences": {
          readOccurrences(members);

          const visible =
            schedule !== undefined &&
            (members.length === 0 || members.some((id) => id === schedule.calendar.ownerId));

          return respond(Response.json(visible ? schedule.occurrences : []));
        }

        case "/api/task-occurrences": {
          readOccurrences(members);
          const occurrence = exampleOccurrence(`Chore for ${members[0] ?? "everyone"}`);

          const snapshot = {
            ...occurrence,
            taskVersion: "task-revision",
            slots: occurrence.slots.map((slot) => ({ ...slot, slotVersion: "slot-revision" })),
          } satisfies VersionedTaskOccurrence;

          return respond(Response.json([snapshot]));
        }

        case "/api/task-completions":
          if (writeChore === undefined || request.method !== "PUT")
            return yield* Effect.die("Unexpected task completion request");

          return respond(yield* writeChore(url.searchParams.get("timeZone")));

        default:
          return yield* Effect.die(`Unexpected request: ${url.pathname}`);
      }
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return Layer.succeed(HttpClient.HttpClient, http);
}

it.effect("starts from a Today member link and follows browser back and forward", () =>
  Effect.gen(function* () {
    const adaUrl = `${today}&member=ada${extras}`;
    const maxUrl = `${today}&member=max${extras}`;
    const allUrl = `${today}${extras}`;
    const history = Router.memoryHistory(adaUrl);
    const reads: Array<ReadonlyArray<string>> = [];
    const departures: Array<ReadonlyArray<string>> = [];
    let timerReads = 0;
    const preparation: Array<ReadonlyArray<string>> = [];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toExist();
      yield* play.expect(chore("Chore for everyone")).toBeAbsent();
      yield* play.expect(HtmlLocator.role("button", { name: "Post announcement" })).toExist();
      yield* play
        .expect(HtmlLocator.role("list", { name: "Timer summary" }))
        .toHaveText("Kitchen timersNo timers");
      expect(timerReads).toBe(1);
      expect(reads).toEqual([["ada"], ["ada"]]);
      expect(departures).toEqual([["ada"]]);
      expect(preparation).toEqual([["ada"]]);

      yield* play.click(person("Max"));
      yield* play.expect(person("Max")).toBeFocused();
      yield* play.expect(chore("Chore for max")).toExist();
      yield* play.expect(chore("Chore for ada")).toBeAbsent();
      yield* play.click(person("Everyone"));
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(timerReads).toBe(1);
      expect(history.entries()).toEqual([adaUrl, maxUrl, allUrl]);
      expect(departures).toEqual([["ada"], ["max"], []]);
      expect(preparation).toEqual([["ada"], ["max"], []]);

      history.go(-1);
      yield* play.expect(person("Max")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for max")).toExist();

      history.go(-1);
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toExist();

      history.go(2);
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for everyone")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(Effect.succeed(household), (members) => reads.push(members), {
            readDepartures: (members) => departures.push(members),
            readTimers: () => {
              timerReads++;
            },
            readPreparation: (members) => preparation.push(members),
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("replaces an unknown or deleted Today member after the roster settles", () =>
  Effect.gen(function* () {
    const adaUrl = `${today}&member=ada${extras}`;
    const allUrl = `${today}${extras}`;
    const history = Router.memoryHistory(`${today}&member=unknown${extras}`);
    const rosterReady = yield* Deferred.make<void>();
    const changes = yield* Queue.unbounded<Uint8Array>();
    const reads: Array<ReadonlyArray<string>> = [];
    const departures: Array<ReadonlyArray<string>> = [];
    const preparation: Array<ReadonlyArray<string>> = [];
    let roster = household;

    const readMembers = Deferred.await(rosterReady).pipe(Effect.map(() => roster));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(chore("Chore for everyone")).toBeAbsent();
      expect(reads).toEqual([]);
      expect(departures).toEqual([]);
      expect(preparation).toEqual([]);

      yield* Deferred.succeed(rosterReady, undefined);
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.entries()).toEqual([allUrl]);
      expect(reads).toEqual([[], []]);
      expect(departures).toEqual([[]]);
      expect(preparation).toEqual([[]]);

      yield* play.click(person("Ada"));
      yield* play.click(person("Everyone"));
      yield* play.click(person("Ada"));
      yield* play.expect(chore("Chore for ada")).toExist();
      roster = household.filter(({ id }) => id !== "ada");
      yield* Queue.offer(changes, new TextEncoder().encode('data: "changed"\n\n'));
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(person("Ada")).toBeAbsent();
      yield* play.expect(chore("Chore for ada")).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.entries()).toEqual([allUrl, adaUrl, allUrl, allUrl]);

      history.go(-2);
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toBeAbsent();
      expect(history.entries()).toEqual([allUrl, allUrl, allUrl, allUrl]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(readMembers, (members) => reads.push(members), {
            readDepartures: (members) => departures.push(members),
            readPreparation: (members) => preparation.push(members),
            changes: Stream.fromQueue(changes),
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("can clear a member link when the roster stays unavailable", () =>
  Effect.gen(function* () {
    const adaUrl = `${today}&member=ada${extras}`;
    const history = Router.memoryHistory(adaUrl);
    const everyone = HtmlLocator.role("button", { name: "Show everyone" });
    const reads: Array<ReadonlyArray<string>> = [];
    const departures: Array<ReadonlyArray<string>> = [];
    const preparation: Array<ReadonlyArray<string>> = [];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(everyone).toExist();
      expect(reads).toEqual([]);
      expect(departures).toEqual([]);
      expect(preparation).toEqual([]);
      yield* play.click(everyone);
      yield* play.expect(everyone).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.current().url).toBe(`${today}${extras}`);
      expect(reads).toEqual([[], []]);
      expect(departures).toEqual([[]]);
      expect(preparation).toEqual([[]]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(Effect.fail("unavailable"), (members) => reads.push(members), {
            readDepartures: (members) => departures.push(members),
            readPreparation: (members) => preparation.push(members),
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("retries the roster for a member link without loading Everyone’s plans or chores", () =>
  Effect.gen(function* () {
    const adaUrl = `${today}&member=ada${extras}`;
    const history = Router.memoryHistory(adaUrl);
    const roster = yield* Deferred.make<typeof household>();
    const reads: Array<ReadonlyArray<string>> = [];
    const departures: Array<ReadonlyArray<string>> = [];
    const preparation: Array<ReadonlyArray<string>> = [];
    let rosterReads = 0;

    const readMembers = Effect.suspend(() => {
      rosterReads++;

      return rosterReads === 1 ? Effect.fail("unavailable" as const) : Deferred.await(roster);
    });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      const retry = HtmlLocator.role("button", { name: "Retry members" });
      const alert = HtmlLocator.role("alert");

      yield* play.expect(alert).toHaveText("Couldn’t load household members.");
      yield* play.expect(Locator.text("Loading today’s chores…")).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toBeAbsent();
      expect(reads).toEqual([]);
      expect(departures).toEqual([]);
      expect(preparation).toEqual([]);
      expect(history.entries()).toEqual([adaUrl]);

      yield* play.click(retry);
      yield* play.expect(retry).toHaveAttributes({ "aria-disabled": "true", "aria-busy": "true" });
      yield* play.expect(retry).toBeFocused();
      yield* play.expect(Locator.text("Retrying members…")).toExist();
      yield* play.click(retry);
      yield* play.expectIgnored();
      expect(rosterReads).toBe(2);
      expect(reads).toEqual([]);
      expect(departures).toEqual([]);
      expect(preparation).toEqual([]);

      yield* Deferred.succeed(roster, household);
      yield* play.expect(alert).toBeAbsent();
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toExist();
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
      expect(reads).toEqual([["ada"], ["ada"]]);
      expect(departures).toEqual([["ada"]]);
      expect(preparation).toEqual([["ada"]]);
      expect(history.entries()).toEqual([adaUrl]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(readMembers, (members) => reads.push(members), {
            readDepartures: (members) => departures.push(members),
            readPreparation: (members) => preparation.push(members),
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "closes event and day details when the member URL changes in either history direction",
  () =>
    Effect.gen(function* () {
      const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
      const date = "2026-12-02";

      const morning = Temporal.PlainDate.from(date).toZonedDateTime({
        timeZone,
        plainTime: "09:00",
      });

      yield* TestClock.setTime(morning.epochMilliseconds);

      const dateLabel = new Intl.DateTimeFormat(locale, {
        calendar: "gregory",
        dateStyle: "full",
        timeZone,
      }).format(morning.epochMilliseconds);

      const history = Router.memoryHistory(today);

      const schedule = {
        calendar: {
          value: { id: "family", name: "Family", colour: "#27634c", timeZone },
          ownerId: "ada",
          source: "local",
          version: "1",
        } satisfies typeof StoredCalendar.Type,
        occurrences: [
          timed(
            "Library visit",
            morning.add({ hours: 1 }).toInstant().toString(),
            morning.add({ hours: 2 }).toInstant().toString(),
          ),
          allDay("School holiday", date, "2026-12-03"),
        ],
      };

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
        const dialog = HtmlLocator.role("dialog");
        const viewEvent = HtmlLocator.role("button", { name: "View event details" });
        const viewDay = HtmlLocator.role("button", { name: `${dateLabel}, Today` });

        yield* play.click(person("Ada"));
        yield* play.click(viewEvent);
        yield* play.expect(HtmlLocator.role("dialog", { name: "Library visit" })).toExist();

        history.go(-1);
        yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
        yield* play.expect(viewEvent).toExist();
        yield* play.expect(dialog).toBeAbsent();

        history.go(1);
        yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
        yield* play.expect(dialog).toBeAbsent();

        history.go(-1);
        yield* play.click(viewDay);
        yield* play.expect(HtmlLocator.role("dialog", { name: /^Schedule for / })).toExist();

        history.go(1);
        yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
        yield* play.expect(viewDay).toExist();
        yield* play.expect(dialog).toBeAbsent();

        history.go(-1);
        yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
        yield* play.expect(dialog).toBeAbsent();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, history }),
            todayHttp(Effect.succeed(household), () => undefined, { schedule }),
            TestHost.layer(),
          ),
        ),
      );
    }),
);

it.effect("refreshes visible weather by revision and pauses forecast polling until wake", () =>
  Effect.gen(function* () {
    const fetchedAt = "2026-12-01T18:00:25Z";

    yield* TestClock.setTime(Date.parse(fetchedAt) + 5000);

    const changes = yield* Queue.unbounded<Uint8Array>();
    const changed = Queue.offer(changes, new TextEncoder().encode('data: "changed"\n\n'));

    const keepalives = Stream.tick("15 seconds").pipe(
      Stream.drop(1),
      Stream.as(new TextEncoder().encode(": keepalive\n\n")),
    );

    const reading = {
      version: 1,
      status: "fresh",
      attribution: { ...weatherAttribution, convertedToFahrenheit: true },
      unit: "fahrenheit",
      temperature: 64.51,
      weatherCode: 2,
      fetchedAt,
      forecastDate: "2026-12-01",
      timeZone: "UTC",
      daily: { high: 69.8, low: 42.1 },
    } as const;

    let settings: typeof WeatherSettings.Type = {
      version: 1,
      unit: "fahrenheit",
      location: { latitudeTenths: 0, longitudeTenths: -1401 },
      canConfigure: true,
    };

    let forecast: typeof HouseholdWeather.Type = { status: "unavailable", version: 1 };
    let reads = 0;
    let opened = 0;

    const http = todayHttp(Effect.succeed(household), () => undefined, {
      changes: Stream.merge(Stream.fromQueue(changes), keepalives, { haltStrategy: "left" }),
      openedChanges: () => {
        opened++;
      },
      readSettings: () => settings,
      readWeather: () => {
        reads++;

        return forecast;
      },
    });

    const weather = HtmlLocator.role("group", { name: "Weather" });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(weather).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(reads).toBe(1);

      forecast = reading;
      yield* TestClock.adjust("59 seconds");
      expect(reads).toBe(1);
      yield* TestClock.adjust("1 second");
      yield* play
        .expect(weather)
        .toHaveText(/65°F.*Partly cloudy.*High 70°.*Low 42°.*Rounded and converted to °F/u);
      yield* play
        .expect(HtmlLocator.role("link", { name: "Weather data by Open-Meteo" }))
        .toHaveAttribute("href", weatherAttribution.url);
      yield* play
        .expect(HtmlLocator.role("link", { name: "CC BY 4.0" }))
        .toHaveAttribute("href", weatherAttribution.licenseUrl);

      for (const name of ["Weather data by Open-Meteo", "CC BY 4.0"]) {
        const credit = HtmlLocator.role("link", { name });
        yield* play.expect(credit).toHaveAttribute("target", "_blank");
        yield* play.expect(credit).toHaveAttribute("rel", "noopener noreferrer");
      }

      expect(reads).toBe(2);
      expect(opened).toBe(1);

      settings = { ...settings, version: 2 };
      yield* changed;
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(weather).toBeAbsent();
      expect(reads).toBe(3);

      forecast = { ...reading, version: 2, temperature: -0.4 };
      yield* TestHost.setVisible(false);
      yield* TestClock.adjust("15 minutes");
      expect(reads).toBe(3);
      yield* TestHost.setVisible(true);
      yield* play.expect(weather).toHaveText(/^0°F.*Stale reading/u);
      expect(reads).toBe(4);

      yield* TestClock.adjust("43 minutes");
      yield* TestClock.adjust("54 seconds");
      yield* play.expect(weather).toHaveText(/Stale reading/u);
      yield* TestClock.adjust("1 second");
      yield* play.expect(weather).toBeAbsent();

      settings = { ...settings, version: 3, location: null };
      yield* changed;
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      const readsBeforeClear = reads;
      yield* TestClock.adjust("2 minutes");
      expect(reads).toBe(readsBeforeClear);
      yield* play.expect(weather).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          http,
          Router.memory({ routes: AppRoute, history: Router.memoryHistory(today) }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect("replaces a superseded timer read on household changes", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<Uint8Array>();
    const staleList = yield* Deferred.make<typeof KitchenTimerList.Type>();
    const changed = Queue.offer(changes, new TextEncoder().encode('data: "changed"\n\n'));

    const pasta = {
      id: "pasta",
      name: "Pasta",
      version: "30000000-0000-4000-a000-000000000001",
      durationMs: 60000,
      remainingMs: 60000,
      deadlineMs: 60000,
      state: "running",
    } as const;

    const running = { serverNowMs: 0, timers: [pasta] };

    const paused = {
      serverNowMs: 1,
      timers: [{ ...pasta, state: "paused", deadlineMs: null }],
    } as const;

    let reads = 0;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      const timer = HtmlLocator.role("list", { name: "Timer summary" });

      yield* play.expect(chore("Chore for everyone")).toExist();
      yield* play.expect(timer).toHaveText("Kitchen timers1 running · Pasta1:00");
      yield* changed;
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      expect(reads).toBe(2);

      yield* changed;
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(timer).toHaveText("Kitchen timers1 paused");
      yield* Deferred.succeed(staleList, running);
      yield* TestHost.settle;
      yield* play.expect(timer).toHaveText("Kitchen timers1 paused");
      expect(reads).toBe(3);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history: Router.memoryHistory(today) }),
          todayHttp(Effect.succeed(household), () => undefined, {
            changes: Stream.fromQueue(changes),
            readTimers: () => {
              reads++;

              if (reads === 2) return Deferred.await(staleList);

              return Effect.succeed(reads === 1 ? running : paused);
            },
          }),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "updates the date and dinner from a peer change without waiting for another clock tick",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-11-01T07:30:20Z"));
      const changes = yield* Queue.unbounded<Uint8Array>();

      const notifyPeerChange = Queue.offer(
        changes,
        new TextEncoder().encode('data: "changed"\n\n'),
      );

      let setting: HouseholdTimeZone | null = null;
      const todayDate = Locator.className("today-overview-date");
      const dinner = HtmlLocator.role("link", { name: /Meal planner/ });

      const retry = HtmlLocator.role("button", {
        name: "Try again to load the household time zone",
      });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
        yield* play.expect(todayDate).toBeAbsent();
        yield* play.expect(HtmlLocator.role("link", { name: "Settings" })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: "Lists" })).toExist();
        setting = { timeZone: "Pacific/Honolulu", version: 1 };
        yield* play.click(retry);
        yield* play.expect(todayDate).toHaveAttribute("datetime", "2026-10-31");
        yield* play.expect(dinner).toHaveAttribute("href", "/meals?date=2026-10-31");

        setting = { timeZone: "America/New_York", version: 2 };
        yield* notifyPeerChange;
        yield* Effect.yieldNow;
        yield* TestHost.settle;
        yield* play.expect(todayDate).toHaveAttribute("datetime", "2026-11-01");
        yield* play.expect(dinner).toHaveAttribute("href", "/meals?date=2026-11-01");

        setting = null;
        yield* notifyPeerChange;
        yield* Effect.yieldNow;
        yield* TestHost.settle;
        yield* play.expect(retry).toExist();
        yield* play.expect(todayDate).toHaveAttribute("datetime", "2026-11-01");
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/today" }),
            todayHttp(Effect.succeed(household), () => {}, {
              changes: Stream.fromQueue(changes),
              readTimeZone: Effect.sync(() => setting),
            }),
          ).pipe(Layer.provideMerge(TestHost.layer())),
        ),
      );
    }),
);

it.effect("keeps a delayed chore time-zone rejection visible across midnight and refetch", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-02T07:59:59Z"));
    const complete = yield* Deferred.make<void>();
    const refreshed = yield* Deferred.make<HouseholdTimeZone>();
    const writes: Array<string | null> = [];
    let changed = false;
    const timeZone = "America/Los_Angeles";
    const savedZone = "Pacific/Honolulu";

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      const date = Locator.className("today-overview-date");
      const toggle = HtmlLocator.role("checkbox", { name: /^Chore for everyone(?:, Saving…)?$/u });
      const alert = HtmlLocator.role("alert");

      yield* play.expect(date).toHaveAttribute("datetime", "2026-12-01");
      yield* play.click(toggle);
      expect(writes).toEqual([timeZone]);

      yield* TestClock.adjust("1 second");
      yield* play.expect(date).toHaveAttribute("datetime", "2026-12-02");
      yield* play.click(toggle);
      expect(writes).toEqual([timeZone]);

      changed = true;
      yield* Deferred.succeed(complete, undefined);
      yield* play.expect(alert).toHaveText(/household time zone changed/);
      yield* play.expect(toggle).toHaveAttribute("aria-disabled", "true");
      yield* play.click(toggle);
      expect(writes).toEqual([timeZone]);
      yield* TestHost.setVisible(false);
      yield* play.expect(date).toBeAbsent();
      yield* play.expect(alert).toHaveText(/household time zone changed/);
      yield* TestHost.setVisible(true);

      yield* Deferred.succeed(refreshed, { timeZone: savedZone, version: 2 });
      yield* play.expect(date).toHaveAttribute("datetime", "2026-12-01");
      yield* play.expect(toggle).toBeDisabled(false);
      yield* play.expect(alert).toHaveText(/household time zone changed/);
      yield* play.click(HtmlLocator.role("button", { name: "Dismiss time zone alert" }));
      yield* play.expect(alert).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, url: "/today" }),
          todayHttp(Effect.succeed(household), () => {}, {
            readTimeZone: Effect.suspend(() =>
              changed ? Deferred.await(refreshed) : Effect.succeed({ timeZone, version: 1 }),
            ),
            writeChore: (zone) =>
              Effect.sync(() => writes.push(zone)).pipe(
                Effect.andThen(Deferred.await(complete)),
                Effect.as(
                  Response.json(
                    Schema.encodeSync(Schema.toCodecJson(HouseholdTimeZoneMismatch))(
                      new HouseholdTimeZoneMismatch({ timeZone: savedZone }),
                    ),
                    { status: 409 },
                  ),
                ),
              ),
          }),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);
