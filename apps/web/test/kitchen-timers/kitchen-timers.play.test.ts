import { expect, it } from "@effect/vitest";
import { KitchenTimerList } from "@fridgedoor/domain/kitchen-timers";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { KitchenTimers } from "../../src/kitchen-timers/kitchen-timers.ts";

const timerId = "oven";

const serverNowMs = 999_000;

const version = "20000000-0000-4000-a000-000000000001";

it.effect(
  "counts down from server time, announces expiry when it changes, and reads again on wake",
  () =>
    Effect.gen(function* () {
      let reads = 0;
      const oven = { id: timerId, name: "Oven", durationMs: 3000, version };

      const beans = {
        id: "beans",
        name: "Beans",
        durationMs: 30_000,
        version,
        state: "paused",
        remainingMs: 4300,
        deadlineMs: null,
      } as const;

      let response: typeof KitchenTimerList.Type = {
        serverNowMs,
        timers: [
          { ...oven, state: "running", deadlineMs: serverNowMs + 3000, remainingMs: 3000 },
          beans,
        ],
      };

      const http = HttpClient.make((request, url) =>
        Effect.sync(() => {
          expect([request.method, url.pathname, url.search]).toEqual([
            "GET",
            "/api/kitchen-timers",
            "",
          ]);
          reads++;

          return HttpClientResponse.fromWeb(request, Response.json(response));
        }),
      ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(KitchenTimers, {});
        const open = HtmlLocator.role("button", { name: "Kitchen timers" });
        const status = HtmlLocator.role("status");
        const ovenReading = HtmlLocator.role("timer", { name: "Oven" });
        const beansReading = HtmlLocator.role("timer", { name: "Beans" });
        const draft = HtmlLocator.role("textbox", { name: "Timer name" });

        yield* play.expect(status).toHaveText("1 running · 1 paused");
        yield* play.click(open);
        yield* play.type(draft, "Bread");
        yield* play.expect(ovenReading).toHaveText("0:03");
        yield* play.expect(beansReading).toHaveText("0:05");
        yield* play.expect(ovenReading).toHaveAttribute("aria-live", "off");
        yield* TestClock.adjust("1 second");
        yield* play.expect(ovenReading).toHaveText("0:02");
        yield* play.expect(status).toHaveText("1 running · 1 paused");
        yield* TestClock.adjust("2 seconds");
        yield* play.expect(status).toHaveText("1 paused · 1 finished");
        yield* play.expect(HtmlLocator.role("button", { name: "Dismiss Oven" })).toExist();
        yield* play.expect(beansReading).toHaveText("0:05");
        yield* TestClock.adjust("5 seconds");
        expect(reads).toBe(1);

        yield* TestHost.setVisible(false);
        response = { serverNowMs: serverNowMs + 8000, timers: [beans] };
        yield* TestClock.adjust("1 minute");
        expect(reads).toBe(1);
        yield* TestHost.setVisible(true);
        yield* play.expect(status).toHaveText("1 paused");
        yield* play.expect(draft).toHaveValue("Bread");
        expect(reads).toBe(2);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(Layer.succeed(HttpClient.HttpClient, http), TestHost.layer()),
        ),
      );
    }),
);

it.effect("shows the finished timer alert even when the regular widget is hidden", () =>
  Effect.gen(function* () {
    const http = HttpClient.make((request) =>
      Effect.sync(() =>
        HttpClientResponse.fromWeb(
          request,
          Response.json({
            serverNowMs,
            timers: [
              {
                id: timerId,
                name: "Oven",
                durationMs: 3000,
                version,
                state: "running",
                remainingMs: 3000,
                deadlineMs: serverNowMs + 3000,
              },
            ],
          }),
        ),
      ),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(KitchenTimers, { alertsOnly: true });
      const open = HtmlLocator.role("button", { name: "1 timer finished · Kitchen timers" });

      yield* play.expect(open).toBeAbsent();
      yield* TestClock.adjust("3 seconds");
      yield* play.expect(open).toHaveText("1 timer finished");
      yield* play.click(open);
      yield* play.expect(HtmlLocator.role("button", { name: "Dismiss Oven" })).toExist();
    }).pipe(
      Effect.provide(Layer.mergeAll(Layer.succeed(HttpClient.HttpClient, http), TestHost.layer())),
    );
  }),
);
