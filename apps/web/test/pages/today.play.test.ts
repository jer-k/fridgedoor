import { expect, it } from "@effect/vitest";
import type { Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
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
  }: {
    readonly changes?: Stream.Stream<Uint8Array>;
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

      switch (url.pathname) {
        case "/api/changes": {
          const body = yield* Stream.toReadableStreamEffect(changes);

          return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
        }

        case "/api/members":
          return yield* Effect.match(readMembers, {
            onFailure: () => respond(new Response(null, { status: 503 })),
            onSuccess: (members) => respond(Response.json(members)),
          });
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

        case "/api/task-occurrences":
          readOccurrences(members);

          return respond(
            Response.json([exampleOccurrence(`Chore for ${members[0] ?? "everyone"}`)]),
          );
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

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toExist();
      yield* play.expect(chore("Chore for everyone")).toBeAbsent();
      expect(reads).toEqual([["ada"], ["ada"]]);

      yield* play.click(person("Max"));
      yield* play.expect(person("Max")).toBeFocused();
      yield* play.expect(chore("Chore for max")).toExist();
      yield* play.expect(chore("Chore for ada")).toBeAbsent();
      yield* play.click(person("Everyone"));
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.entries()).toEqual([adaUrl, maxUrl, allUrl]);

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
          todayHttp(Effect.succeed(household), (members) => reads.push(members)),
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
    let roster = household;

    const readMembers = Deferred.await(rosterReady).pipe(Effect.map(() => roster));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(chore("Chore for everyone")).toBeAbsent();
      expect(reads).toEqual([]);

      yield* Deferred.succeed(rosterReady, undefined);
      yield* play.expect(person("Everyone")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.entries()).toEqual([allUrl]);
      expect(reads).toEqual([[], []]);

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

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppNoDeps, Router.props(AppRoute));
      yield* play.expect(everyone).toExist();
      expect(reads).toEqual([]);
      yield* play.click(everyone);
      yield* play.expect(everyone).toBeAbsent();
      yield* play.expect(chore("Chore for everyone")).toExist();
      expect(history.current().url).toBe(`${today}${extras}`);
      expect(reads).toEqual([[], []]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(Effect.fail("unavailable"), (members) => reads.push(members)),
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
      expect(history.entries()).toEqual([adaUrl]);

      yield* play.click(retry);
      yield* play.expect(retry).toBeDisabled();
      expect(rosterReads).toBe(2);
      expect(reads).toEqual([]);

      yield* Deferred.succeed(roster, household);
      yield* play.expect(alert).toBeAbsent();
      yield* play.expect(person("Ada")).toHaveAttribute("aria-checked", "true");
      yield* play.expect(chore("Chore for ada")).toExist();
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
      expect(reads).toEqual([["ada"], ["ada"]]);
      expect(history.entries()).toEqual([adaUrl]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, history }),
          todayHttp(readMembers, (members) => reads.push(members)),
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
