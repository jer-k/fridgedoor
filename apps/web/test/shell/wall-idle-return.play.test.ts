// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { Effect, Scheduler, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { AppShell } from "../../src/shell/app-shell.ts";
import { DisplayClient, displayIdStorageKey } from "../../src/display/display-preferences.ts";
import { wallIdleStorageKey } from "../../src/display/wall-idle-preference.ts";
import { AppRoute } from "../../src/routes.ts";

const Message = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

const RoutedShell = Html.component({
  name: "RoutedShell",
  props: Schema.Struct({ route: AppRoute }),
  model: AppRoute,
  message: Message,
}).make({
  init: ({ props }) => props.route,
  update: { ChangedRoute: (_, { route }) => route },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => Message.ChangedRoute({ route })),
  ],
  view: (h, route) => AppShell(h, { props: { route }, slots: { content: h.h1("Household") } }),
});

const idleMs = 120_000;

const search = { view: "by-person", density: "wall" } as const;

const calendar = AppRoute.Calendar({ search: { ...search, member: "ada", date: "2026-12-12" } });

const tasks = AppRoute.Tasks({ search });

const today = AppRoute.Today({ search });

const settings = AppRoute.Settings({ search });

const settle = Effect.promise(() => setImmediate());

const advance = (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(settle));

const timerCount = TestClock.testClockWith((clock) =>
  Effect.sync(() => clock.stateUnsafe().sleeps.length),
);

const http = HttpClient.make((request, url) =>
  url.pathname === "/api/kitchen-timers"
    ? Effect.sync(() =>
        HttpClientResponse.fromWeb(request, Response.json({ serverNowMs: 0, timers: [] })),
      )
    : Effect.never,
).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

const mountShell = Effect.fnUntraced(function* () {
  const router = yield* Router.Router;
  const root = document.createElement("div");
  document.body.append(root);
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      root.remove();
      localStorage.removeItem(wallIdleStorageKey);
    }),
  );

  yield* BrowserHost.mountEffect(RoutedShell, Router.props(AppRoute), root, {
    head: false,
  }).pipe(
    Effect.provideService(HttpClient.HttpClient, http),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );

  yield* settle;
  expect(root.querySelector("nav"), root.innerHTML).not.toBeNull();

  return {
    root,
    navigate: (route: typeof AppRoute.Type) => router.push(route).pipe(Effect.andThen(settle)),
    url: () => router.location().url,
    activity: () => {
      const nav = root.querySelector("nav");
      assert.isNotNull(nav);
      nav.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    },
  };
});

it.effect(
  "waits for protected activity, dims again after waking, and restores idle return at dawn",
  () =>
    Effect.gen(function* () {
      const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";
      localStorage.setItem(displayIdStorageKey, id);
      localStorage.setItem(wallIdleStorageKey, "true");

      const blocker = document.createElement("div");
      blocker.setAttribute("data-prevent-idle", "");
      document.body.append(blocker);

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          localStorage.removeItem(displayIdStorageKey);
          blocker.remove();
        }),
      );
      yield* TestClock.setTime(new Date(2026, 11, 12, 22).getTime());

      const client = DisplayClient.of({
        get: Effect.succeed({
          id,
          version: 1,
          launch: "calendar",
          density: "wall",
          wallIdleReturn: true,
        }),
        getNightSchedule: Effect.succeed({
          id,
          version: 1,
          enabled: true,
          start: "22:00",
          end: "22:09",
        }),
        save: () => Effect.never,
        saveNightSchedule: () => Effect.never,
        getTodayLayout: Effect.never,
        saveTodayLayout: () => Effect.never,
        changes: Stream.empty,
      });

      const shell = yield* mountShell().pipe(Effect.provideService(DisplayClient, client));
      const wakeButton = () => shell.root.querySelector<HTMLButtonElement>(".wall-night-wake");

      yield* advance(idleMs * 2);
      expect(wakeButton()).toBeNull();
      expect(shell.url()).toBe(AppRoute.print(calendar));
      blocker.removeAttribute("data-prevent-idle");
      yield* settle;

      yield* advance(idleMs - 1);
      expect(wakeButton()).toBeNull();
      yield* advance(1);

      const button = wakeButton();
      assert.isNotNull(button);
      expect(shell.root.querySelector(".app")?.hasAttribute("inert")).toBe(true);
      expect(shell.url()).toBe(AppRoute.print(calendar));

      button.click();
      yield* settle;
      expect(wakeButton()).toBeNull();
      expect(shell.root.querySelector(".app")?.hasAttribute("inert")).toBe(false);

      yield* advance(idleMs - 1);
      expect(wakeButton()).toBeNull();
      yield* advance(1);
      expect(wakeButton()).not.toBeNull();

      yield* advance(60_000);
      expect(wakeButton()).toBeNull();
      expect(shell.url()).toBe(AppRoute.print(calendar));

      yield* advance(idleMs);
      expect(shell.url()).toBe(AppRoute.print(today));
      yield* shell.navigate(settings);
      expect(shell.root.querySelector("[data-idle-zone]")).toBeNull();
      yield* advance(5 * 60_000);
      expect(yield* timerCount).toBe(0);
    }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(calendar) }))),
);

it.effect("keeps all timers off by default and only arms on opted-in wall pages", () =>
  Effect.gen(function* () {
    localStorage.removeItem(wallIdleStorageKey);
    const shell = yield* mountShell();

    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs * 2);
    expect(shell.url()).toBe(AppRoute.print(tasks));

    localStorage.setItem(wallIdleStorageKey, "true");
    yield* shell.navigate(settings);
    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs);
    expect(shell.url()).toBe(AppRoute.print(settings));

    const standard = AppRoute.Calendar({ search: { view: search.view } });
    yield* shell.navigate(standard);
    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs);
    expect(shell.url()).toBe(AppRoute.print(standard));

    yield* shell.navigate(calendar);
    expect(yield* timerCount).toBe(1);
    yield* advance(idleMs);
    expect(shell.url()).toBe(AppRoute.print(today));
    expect(yield* timerCount).toBe(0);
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(tasks) }))),
);

it.effect("uses a fresh deadline after activity and navigation", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const shell = yield* mountShell();

    yield* advance(idleMs - 1);
    yield* shell.navigate(tasks);
    yield* advance(idleMs - 1);
    shell.activity();
    yield* advance(idleMs - 1);
    expect(shell.url()).toBe(AppRoute.print(tasks));
    expect(yield* timerCount).toBe(1);

    yield* advance(1);
    expect(shell.url()).toBe(AppRoute.print(today));
    expect(yield* timerCount).toBe(0);
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(calendar) }))),
);

it.effect("waits for all portalled interaction to finish before starting a fresh interval", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const shell = yield* mountShell();
    yield* advance(idleMs - 1);

    const drawer = document.createElement("div");
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("data-open", "");
    const confirmation = document.createElement("div");
    confirmation.setAttribute("role", "alertdialog");
    confirmation.setAttribute("data-open", "");
    document.body.append(drawer, confirmation);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        drawer.remove();
        confirmation.remove();
      }),
    );
    yield* settle;

    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs * 2);
    expect(shell.url()).toBe(AppRoute.print(tasks));

    confirmation.remove();
    yield* settle;
    expect(yield* timerCount).toBe(0);
    drawer.removeAttribute("data-open");
    yield* settle;

    yield* advance(idleMs - 1);
    expect(shell.url()).toBe(AppRoute.print(tasks));
    yield* advance(1);
    expect(shell.url()).toBe(AppRoute.print(today));
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(tasks) }))),
);

it.effect("suspends tracking while hidden and observes preference changes from this browser", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    yield* Effect.addFinalizer(() => Effect.sync(() => visibility.mockRestore()));
    const shell = yield* mountShell();

    yield* advance(idleMs - 1);
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    yield* settle;
    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs * 2);
    expect(shell.url()).toBe(AppRoute.print(calendar));

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    yield* settle;
    expect(yield* timerCount).toBe(1);
    yield* advance(idleMs - 1);
    expect(shell.url()).toBe(AppRoute.print(calendar));

    localStorage.setItem(wallIdleStorageKey, "false");
    window.dispatchEvent(new StorageEvent("storage", { key: wallIdleStorageKey }));
    yield* settle;
    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs * 2);
    expect(shell.url()).toBe(AppRoute.print(calendar));
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(calendar) }))),
);

it.effect("renders a standalone wall shell without starting a timer", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const root = document.createElement("div");
    document.body.append(root);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        root.remove();
        localStorage.removeItem(wallIdleStorageKey);
      }),
    );

    const StandaloneShell = Html.component({
      name: "StandaloneShell",
      model: Schema.Null,
      message: Schema.Never,
    }).make({
      init: () => null,
      update: {},
      view: (h) => AppShell(h, { props: { route: tasks }, slots: { content: h.h1("Household") } }),
    });

    yield* BrowserHost.mountEffect(StandaloneShell, {}, root, { head: false }).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );
    yield* settle;

    expect(root.querySelector("[data-wall] nav")).not.toBeNull();
    expect(yield* timerCount).toBe(0);
  }),
);
