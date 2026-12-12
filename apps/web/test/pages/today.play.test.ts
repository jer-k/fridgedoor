import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { AppNoDeps } from "../../src/app.ts";
import { AppRoute } from "../../src/routes.ts";
import { exampleOccurrence, household } from "../tasks/board-fixtures.ts";

const person = (name: string) => HtmlLocator.role("radio", { name });

const chore = (name: string) => HtmlLocator.role("checkbox", { name });

const today = "/today?view=by-person&density=wall";

const extras = "&utm_source=fridge#plans";

function todayHttp(
  readMembers: Effect.Effect<typeof household>,
  readOccurrences: (members: ReadonlyArray<string>) => void,
  changes: Stream.Stream<Uint8Array> = Stream.never,
) {
  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const members = url.searchParams.getAll("members");

      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      switch (url.pathname) {
        case "/api/changes": {
          const body = yield* Stream.toReadableStreamEffect(changes);

          return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
        }

        case "/api/members":
          return respond(Response.json(yield* readMembers));
        case "/api/calendars":
          return respond(Response.json([]));
        case "/api/occurrences":
          readOccurrences(members);

          return respond(Response.json([]));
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
          todayHttp(readMembers, (members) => reads.push(members), Stream.fromQueue(changes)),
          TestHost.layer(),
        ),
      ),
    );
  }),
);
