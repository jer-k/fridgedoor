// @vitest-environment happy-dom
import { defaultReminderOptions } from "@fridgedoor/domain/reminders";
import { expect, it } from "@effect/vitest";
import {
  defaultDisplayAppearance,
  defaultDisplayDetails,
  defaultTodayWidgets,
} from "@fridgedoor/domain/displays";
import { Effect, Scheduler } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { App } from "../../src/app.ts";
import {
  displayCacheStorageKey,
  displayIdStorageKey,
} from "../../src/display/display-preferences.ts";
import { AppRoute } from "../../src/routes.ts";
import { household, savedViews } from "../tasks/board-fixtures.ts";

const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const remindersPath = `/api/displays/${id}/reminders/settings`;

const appearancePath = `/api/displays/${id}/appearance`;

const settle = Effect.promise(() => setImmediate());

function host(url: string, response: Effect.Effect<Response>) {
  return Effect.gen(function* () {
    const router = yield* Router.Router;
    const container = document.createElement("div");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
    const calls: string[] = [];

    const http = HttpClient.make((request, url) =>
      Effect.gen(function* () {
        if (url.pathname === "/api/household/time-zone") {
          return HttpClientResponse.fromWeb(request, Response.json({ timeZone: null, version: 0 }));
        }

        if (url.pathname === "/api/members") {
          return HttpClientResponse.fromWeb(request, Response.json(household));
        }

        if (url.pathname === "/api/task-views") {
          return HttpClientResponse.fromWeb(request, Response.json(savedViews));
        }

        if (url.pathname === remindersPath) {
          calls.push(url.pathname);

          return HttpClientResponse.fromWeb(
            request,
            Response.json({ id, version: 0, ...defaultReminderOptions }),
          );
        }

        if (url.pathname === appearancePath) {
          calls.push(url.pathname);

          return HttpClientResponse.fromWeb(
            request,
            Response.json({ id, version: 0, ...defaultDisplayAppearance }),
          );
        }

        if (url.pathname.startsWith("/api/displays/")) {
          calls.push(url.pathname);

          const body = url.pathname.endsWith("/today-layout")
            ? Response.json({ id, version: 0, customized: false, widgets: defaultTodayWidgets })
            : yield* response;

          return HttpClientResponse.fromWeb(request, body);
        }

        return HttpClientResponse.fromWeb(request, Response.json([]));
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    yield* BrowserHost.mountEffect(App, Router.props(AppRoute), container, { head: false }).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );
    yield* settle;

    return { router, calls };
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url })));
}

const setInstallation = Effect.gen(function* () {
  localStorage.setItem(displayIdStorageKey, id);
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      localStorage.removeItem(displayIdStorageKey);
      localStorage.removeItem(displayCacheStorageKey);
    }),
  );
});

it.effect("opens Tasks on a fresh display with only the explicit view and density", () =>
  Effect.gen(function* () {
    yield* setInstallation;
    const response = Effect.sync(() => Response.json({ id, version: 0, ...defaultDisplayDetails }));
    const { router } = yield* host("/?view=by-person&density=wall&member=ada", response);

    expect(router.location().url).toBe("/tasks?view=by-person&density=wall");
  }),
);

it.effect("opens the saved home page and keeps the explicit task view and layout", () =>
  Effect.gen(function* () {
    yield* setInstallation;

    const response = Effect.sync(() =>
      Response.json({
        id,
        version: 2,
        launch: "today",
        density: "wall",
        wallIdleReturn: false,
      }),
    );

    const { router, calls } = yield* host("/?view=by-time-of-day&density=standard", response);

    expect(router.location().url).toBe("/today?view=by-time-of-day");
    expect(calls.toSorted()).toEqual([
      `/api/displays/${id}`,
      appearancePath,
      remindersPath,
      `/api/displays/${id}/today-layout`,
    ]);
  }),
);

it.effect("preserves a dated, filtered Calendar deep link without resolving home", () =>
  Effect.gen(function* () {
    yield* setInstallation;
    const url = "/calendar?view=by-person&date=2026-12-12&calendarView=week&member=ada";
    const { router, calls } = yield* host(url, Effect.never);

    expect(router.location().url).toBe(url);
    expect(calls.toSorted()).toEqual([appearancePath, remindersPath]);
  }),
);

it.effect("uses the cached home settings after a bounded wait for an unavailable server", () =>
  Effect.gen(function* () {
    yield* setInstallation;
    localStorage.setItem(
      displayCacheStorageKey,
      JSON.stringify({
        ...defaultDisplayDetails,
        id,
        version: 1,
        launch: "calendar",
        density: "wall",
      }),
    );

    const { router } = yield* host("/", Effect.never);
    yield* TestClock.adjust("1 second");
    yield* settle;

    expect(router.location().url).toBe("/calendar?density=wall");
  }),
);

it.effect("keeps the default Tasks launch when the browser rejects installation storage", () =>
  Effect.gen(function* () {
    const storage = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Blocked storage", "SecurityError");
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => storage.mockRestore()));

    const { router, calls } = yield* host("/?view=by-person", Effect.never);

    expect(router.location().url).toBe("/tasks?view=by-person");
    expect(calls).toEqual([]);
  }),
);

it.effect("can leave home while the preference request is still pending", () =>
  Effect.gen(function* () {
    yield* setInstallation;
    const { router } = yield* host("/", Effect.never);
    const deepLink = AppRoute.Today({ search: { member: "ada" } });
    yield* router.push(deepLink);
    yield* TestClock.adjust("1 second");
    yield* settle;

    expect(router.location().url).toBe(AppRoute.print(deepLink));
  }),
);

it.effect("uses the server's idle choice on an explicit wall link", () =>
  Effect.gen(function* () {
    yield* setInstallation;

    const response = Effect.sync(() =>
      Response.json({
        ...defaultDisplayDetails,
        id,
        version: 1,
        launch: "calendar",
        wallIdleReturn: true,
      }),
    );

    const { router, calls } = yield* host("/tasks?view=by-person&density=wall", response);
    expect(router.location().url).toBe("/tasks?view=by-person&density=wall");
    expect(calls).toContain(`/api/displays/${id}`);

    yield* TestClock.adjust("2 minutes");
    yield* settle;

    expect(router.location().url).toBe("/today?view=by-person&density=wall");
  }),
);
