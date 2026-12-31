// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import type { DisplayScreensaver } from "@fridgedoor/domain/displays";
import type { KitchenTimerList } from "@fridgedoor/domain/kitchen-timers";
import { Clock, Effect, Queue, Scheduler, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { DisplayClient, displayIdStorageKey } from "#displays/services/display-preferences";
import { DisplayScreensaverClient } from "#displays/services/display-screensaver";
import { wallIdleStorageKey } from "#displays/services/wall-idle-preference";
import { AppRoute } from "#routes";
import { AppShell } from "#components/app-shell/app-shell";
import { activeInbox } from "../../reminders/components/reminder-inbox.cases.ts";
import { overnightSettings } from "../../reminders/components/reminder-settings.cases.ts";

const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const tasks = AppRoute.Tasks({ search: { density: "wall" } });

const today = AppRoute.Today({ search: { density: "wall" } });

const RouteMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

const settle = Effect.promise(() => setImmediate());

const advance = (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(settle));

const Shell = Html.component({
  name: "ScreensaverShell",
  props: Schema.Struct({ route: AppRoute, reminders: Schema.optionalKey(Schema.Boolean) }),
  model: AppRoute,
  message: RouteMessage,
}).make({
  init: ({ props }) => props.route,
  update: { ChangedRoute: (_, { route }) => route },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => RouteMessage.ChangedRoute({ route })),
  ],
  view: (h, route) =>
    AppShell(h, {
      props: {
        route,
        displayId: h.props.reminders === true ? id : null,
        deviceTimeZone: "UTC",
      },
      slots: { content: h.h1("Household") },
    }),
});

const mount = Effect.fnUntraced(function* (
  timers: typeof KitchenTimerList.Type.timers,
  scheduleEnabled: boolean,
  idleReturn = false,
  reminders = false,
) {
  localStorage.setItem(displayIdStorageKey, id);

  if (idleReturn) localStorage.setItem(wallIdleStorageKey, "true");

  const root = document.createElement("div");
  const changes = yield* Queue.unbounded<"changed">();

  let screensaver: typeof DisplayScreensaver.Type = {
    id,
    version: 1,
    enabled: true,
    idleSeconds: 120,
    slideSeconds: 10,
  };

  document.body.append(root);
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      localStorage.removeItem(displayIdStorageKey);
      localStorage.removeItem(wallIdleStorageKey);
      root.remove();
    }),
  );

  const started = yield* Clock.monotonicTimeNanos;

  const http = HttpClient.make((request, url) => {
    if (url.pathname.endsWith("/reminders/settings"))
      return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(overnightSettings)));

    if (url.pathname.endsWith("/reminders"))
      return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(activeInbox)));

    return url.pathname === "/api/kitchen-timers"
      ? Effect.map(Clock.monotonicTimeNanos, (now) =>
          HttpClientResponse.fromWeb(
            request,
            Response.json({
              serverNowMs: Number((now - started) / 1_000_000n),
              timers,
            }),
          ),
        )
      : Effect.never;
  }).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const route = yield* Router.props(AppRoute);

  yield* BrowserHost.mountEffect(Shell, { ...route, reminders }, root, { head: false }).pipe(
    Effect.provideService(HttpClient.HttpClient, http),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    Effect.provideService(DisplayClient, {
      get: Effect.succeed({
        id,
        version: 0,
        launch: "tasks",
        density: "standard",
        wallIdleReturn: idleReturn,
      } as const),
      getNightSchedule: Effect.succeed({
        id,
        version: 1,
        enabled: scheduleEnabled,
        start: "22:00",
        end: "07:00",
      }),
      save: () => Effect.never,
      saveNightSchedule: () => Effect.never,
      getTodayLayout: Effect.never,
      saveTodayLayout: () => Effect.never,
      changes: Stream.fromQueue(changes),
    }),
    Effect.provideService(DisplayScreensaverClient, {
      get: () => Effect.sync(() => screensaver),
      save: () => Effect.never,
    }),
  );

  yield* settle;

  return {
    root,
    image: () => root.querySelector(".demo-screensaver img:not([hidden])"),
    dimmed: () => root.querySelector(".wall-night-wake") !== null,
    changeScreensaver: (
      patch: Partial<Pick<typeof screensaver, "enabled" | "idleSeconds" | "slideSeconds">>,
    ) =>
      Effect.sync(() => {
        screensaver = { ...screensaver, ...patch, version: screensaver.version + 1 };
        Queue.offerUnsafe(changes, "changed");
      }).pipe(Effect.andThen(settle)),
  };
});

const router = Router.memory({ routes: AppRoute, url: AppRoute.print(tasks) });

it.effect("rotates photos, consumes the wake key and gives the dim clock priority", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(new Date(2026, 11, 12, 21, 57).getTime());

    const route = yield* Router.Router;
    const shell = yield* mount([], true, false, true);
    const reminder = () => shell.root.querySelector(".reminder-row");
    expect(reminder()).not.toBeNull();
    const content = shell.root.querySelector("h1");
    const priorFocus = shell.root.querySelector<HTMLElement>("nav a");
    assert.isNotNull(priorFocus);
    priorFocus.focus();

    yield* advance(119_999);
    expect(shell.image()).toBeNull();
    yield* advance(1);
    expect(shell.image()?.getAttribute("alt")).toContain("lake");
    expect(shell.root.querySelector(".app")?.hasAttribute("inert")).toBe(true);
    expect(reminder()).toBeNull();
    yield* advance(10_000);
    expect(shell.image()?.getAttribute("alt")).toContain("desert");

    const down = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    const key = new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true });

    document.activeElement?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(shell.image()).not.toBeNull();
    window.dispatchEvent(key);
    yield* settle;
    expect(key.defaultPrevented).toBe(true);
    expect(shell.image()).toBeNull();
    expect(route.location().url).toBe(AppRoute.print(tasks));
    expect(shell.root.querySelector("h1")).toBe(content);
    expect(document.activeElement).toBe(priorFocus);
    expect(reminder()).not.toBeNull();

    yield* advance(50_000);
    yield* advance(69_999);
    expect(shell.dimmed()).toBe(false);
    yield* advance(1);
    expect(shell.image()).toBeNull();
    expect(shell.dimmed()).toBe(true);
    expect(reminder()).toBeNull();
  }).pipe(Effect.provide(router)),
);

it.effect("hands off an idle slideshow to the dim clock without exposing the page", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(new Date(2026, 11, 12, 21, 57).getTime());
    const shell = yield* mount([], true);
    yield* advance(120_000);
    expect(shell.image()).not.toBeNull();

    const page = shell.root.querySelector(".app");
    assert.isNotNull(page);
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(page, {
      attributes: true,
      attributeFilter: ["inert"],
      attributeOldValue: true,
    });
    yield* Effect.addFinalizer(() => Effect.sync(() => observer.disconnect()));

    yield* advance(59_999);
    expect(shell.image()).not.toBeNull();
    expect(shell.dimmed()).toBe(false);
    yield* advance(1);
    expect(shell.image()).toBeNull();
    expect(shell.dimmed()).toBe(true);
    expect(page.hasAttribute("inert")).toBe(true);
    expect([...changes, ...observer.takeRecords()]).toEqual([]);
  }).pipe(Effect.provide(router)),
);

it.effect(
  "returns to Today before displaying the slideshow and applies live settings changes",
  () =>
    Effect.gen(function* () {
      const route = yield* Router.Router;
      const shell = yield* mount([], false, true);

      yield* advance(120_000);
      expect(route.location().url).toBe(AppRoute.print(today));
      expect(shell.image()).toBeNull();
      yield* advance(120_000);
      expect(shell.image()?.getAttribute("alt")).toContain("lake");

      yield* shell.changeScreensaver({ idleSeconds: 150, slideSeconds: 20 });
      expect(shell.image()).toBeNull();
      yield* advance(149_999);
      expect(shell.image()).toBeNull();
      yield* advance(1);
      yield* advance(10_000);
      expect(shell.image()?.getAttribute("alt")).toContain("lake");
      yield* advance(10_000);
      expect(shell.image()?.getAttribute("alt")).toContain("desert");

      yield* shell.changeScreensaver({ enabled: false });
      expect(shell.image()).toBeNull();
      yield* advance(150_000);
      expect(shell.image()).toBeNull();
    }).pipe(Effect.provide(router)),
);

it.effect(
  "stops a slideshow for expired timers and waits through hidden tabs and pending work",
  () =>
    Effect.gen(function* () {
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

      yield* Effect.addFinalizer(() => Effect.sync(() => visibility.mockRestore()));

      const shell = yield* mount(
        [
          {
            id: "bread",
            name: "Bread",
            durationMs: 390_000,
            version: id,
            state: "running",
            deadlineMs: 390_000,
            remainingMs: 390_000,
          },
        ],
        false,
      );

      const blocker = document.createElement("div");

      blocker.setAttribute("data-prevent-idle", "");
      shell.root.append(blocker);
      yield* settle;
      yield* advance(120_000);
      expect(shell.image()).toBeNull();
      blocker.remove();
      yield* settle;
      yield* advance(120_000);
      expect(shell.image()).not.toBeNull();

      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      yield* settle;
      expect(shell.image()).toBeNull();
      yield* advance(20_000);

      visibility.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      yield* settle;
      yield* advance(120_000);
      expect(shell.image()).not.toBeNull();
      yield* advance(10_000);
      expect(shell.image()).toBeNull();
      expect(shell.root.querySelector(".app")?.hasAttribute("inert")).toBe(false);
      yield* advance(120_000);
      expect(shell.image()).toBeNull();
    }).pipe(Effect.provide(router)),
);
