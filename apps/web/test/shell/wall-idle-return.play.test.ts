// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import type { ReminderInbox, ReminderSettings } from "@fridgedoor/domain/reminders";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Match, Predicate, Scheduler, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { conform, init, type Observation } from "everystate";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { AppShell } from "../../src/shell/app-shell.ts";
import { DisplayClient, displayIdStorageKey } from "../../src/display/display-preferences.ts";
import { wallIdleStorageKey } from "../../src/display/wall-idle-preference.ts";
import { AppRoute } from "../../src/routes.ts";

import {
  mountVerifiedWall,
  verificationSettings,
  verificationTasks,
  verificationToday,
} from "./wall-idle-return-harness.ts";
import { wallIdleSpec } from "./wall-idle-return-spec.ts";
import { FinishedIdleCheck, wallIdleTrace } from "./wall-idle-return-trace.ts";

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

    const admin = AppRoute.Admin({ search });
    yield* shell.navigate(admin);
    expect(yield* timerCount).toBe(0);
    yield* advance(idleMs);
    expect(shell.url()).toBe(AppRoute.print(admin));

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

it.effect("changing recipes releases the hold while changing the same recipe’s week keeps it", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const shell = yield* mountShell();

    const recipe = (id: string, date: string) =>
      AppRoute.Meals({ search: { ...search, recipe: id, date } });

    const pin = () => shell.root.querySelector<HTMLButtonElement>("nav button");
    yield* shell.navigate(recipe("soup", "2026-12-10"));
    pin()?.click();
    yield* settle;
    yield* shell.navigate(recipe("soup", "2026-12-17"));
    expect(pin()?.getAttribute("aria-label")).toBe("Release page hold");
    yield* shell.navigate(recipe("pie", "2026-12-17"));
    expect(pin()?.getAttribute("aria-label")).toBe("Hold this page");
    yield* advance(idleMs - 1);
    expect(shell.url()).toBe(AppRoute.print(recipe("pie", "2026-12-17")));
    yield* advance(1);
    expect(shell.url()).toBe(AppRoute.print(today));
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(tasks) }))),
);

it.effect("releases the pin when the last idle setting is switched off", () =>
  Effect.gen(function* () {
    localStorage.setItem(wallIdleStorageKey, "true");
    const shell = yield* mountShell();
    const pin = () => shell.root.querySelector<HTMLButtonElement>("nav button");
    pin()?.click();
    yield* settle;
    expect(pin()?.getAttribute("aria-label")).toBe("Release page hold");

    for (const value of ["false", "true"]) {
      localStorage.setItem(wallIdleStorageKey, value);
      window.dispatchEvent(new StorageEvent("storage", { key: wallIdleStorageKey }));
      yield* settle;

      if (value === "false") expect(pin()).toBeNull();
    }

    expect(pin()?.getAttribute("aria-label")).toBe("Hold this page");
    yield* advance(idleMs - 1);
    expect(shell.url()).toBe(AppRoute.print(tasks));
    yield* advance(1);
    expect(shell.url()).toBe(AppRoute.print(today));
    expect(pin()).toBeNull();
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

const verificationRouter = Router.memory({
  routes: AppRoute,
  url: AppRoute.print(verificationTasks),
});

it.effect("a hold survives filter changes and blocks a delayed check and the night clock", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall();
    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;
    const pin = wall.root.querySelector<HTMLButtonElement>('[aria-label="Hold this page"]');
    assert.isNotNull(pin);
    pin.click();
    yield* settle;
    yield* wall.release;
    yield* wall.navigate(tasks);
    expect(pin.isConnected).toBe(true);
    expect(pin.getAttribute("aria-label")).toBe("Release page hold");
    yield* wall.hidden(true);
    yield* wall.hidden(false);
    yield* wall.advance(3 * idleMs);
    expect(wall.overlay()).toBe("none");
    pin.click();
    yield* settle;
    yield* wall.advance(idleMs - 1);
    expect(wall.overlay()).toBe("none");
    yield* wall.advance(1);
    expect(wall.overlay()).toBe("night");
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("rejects a delayed slideshow check after a dialog opens and closes", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall();
    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;
    yield* wall.dialog(true);
    yield* wall.dialog(false);
    yield* wall.release;
    expect(wall.overlay()).toBe("none");
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("night");
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("rejects a delayed Today check after activity wakes the display", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall({ returning: true, photos: false });
    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;
    wall.root
      .querySelector(".app")
      ?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    yield* settle;
    yield* wall.release;
    expect(wall.page()).toBe(AppRoute.print(verificationTasks));
    yield* wall.advance(1);
    expect(wall.overlay()).toBe("none");
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("drops a delayed return when slideshow settings change during the check", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall({
      returning: true,
      photos: false,
      start: new Date(2026, 11, 12, 12),
    });

    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;
    yield* wall.photos(true);
    yield* wall.release;
    expect(wall.page()).toBe(AppRoute.print(verificationTasks));
    yield* wall.advance(idleMs);
    expect(wall.page()).toBe(AppRoute.print(verificationToday));
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("ignores a prior generation's reply when a fresh check is waiting", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall();
    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;

    const idle = wall.frames.find(
      (frame) =>
        Predicate.isTagged(frame, "Update") &&
        frame.component === "WallIdleReturn" &&
        Predicate.isTagged(frame.message, "BecameIdle"),
    );

    if (!Predicate.isTagged(idle, "Update"))
      throw new Error("The idle detector did not issue an idle check");
    const { key } = Schema.decodeUnknownSync(Schema.Struct({ key: Schema.String }))(idle.message);

    yield* wall.advance(60_000);
    yield* wall.release;
    expect(wall.overlay()).toBe("none");

    yield* wall.delayCheck;
    yield* wall.advance(idleMs);
    yield* wall.checked;
    yield* wall.dispatch(FinishedIdleCheck.make({ key, overlay: "night", checkedAt: null }));
    expect(wall.overlay()).toBe("none");

    yield* wall.release;
    expect(wall.overlay()).toBe("night");
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("gates idle tracking and night wake keys on the current mode", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall({
      start: new Date(2026, 11, 12, 22),
      returning: true,
    });

    const key = () => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });

      document.dispatchEvent(event);

      return event.defaultPrevented;
    };

    expect(key()).toBe(false);
    yield* wall.dialog(true);
    yield* wall.advance(idleMs * 2);
    expect(wall.overlay()).toBe("none");
    expect(wall.page()).toBe(AppRoute.print(verificationTasks));
    expect(key()).toBe(false);
    yield* wall.dialog(false);
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("night");
    expect(wall.root.querySelector("[data-idle-zone]")).toBeNull();
    expect(key()).toBe(true);
    yield* settle;
    expect(wall.overlay()).toBe("none");
    expect(key()).toBe(false);

    yield* wall.navigate(verificationSettings);
    expect(yield* timerCount).toBe(0);
    expect(wall.root.querySelector("[data-watch-timers=true]")).toBeNull();
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect("a mounted run through slideshow, dim clock and wake conforms", () =>
  Effect.gen(function* () {
    const wall = yield* mountVerifiedWall({ start: new Date(2026, 11, 12, 21, 53) });
    const pin = wall.root.querySelector<HTMLButtonElement>('[aria-label="Hold this page"]');
    assert.isNotNull(pin);
    pin.click();
    yield* settle;
    expect(pin.getAttribute("aria-label")).toBe("Release page hold");
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("none");
    pin.click();
    yield* settle;
    yield* wall.timers(false);
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("none");
    yield* wall.timers(true);
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("screensaver");
    yield* wall.advance(60_000);
    expect(wall.overlay()).toBe("night");

    wall.root.querySelector<HTMLButtonElement>("[data-night]")?.click();
    yield* settle;
    expect(wall.overlay()).toBe("none");
    yield* wall.hidden(true);
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("none");
    yield* wall.hidden(false);
    yield* wall.advance(idleMs);
    expect(wall.overlay()).toBe("night");
    yield* wall.navigate(verificationSettings);

    const trace = wallIdleTrace(wall.frames);
    expect(trace).toContain('"held":true');

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const spec = wallIdleSpec("Photos");
    const result = conform({ ...spec, trace });
    expect(result.status, JSON.stringify({ trace: trace.split("\n"), result }, null, 2)).toBe(
      "conforms",
    );
    expect(result.matched).toBe(trace.split("\n").length);

    const tampered = wall.frames.map((frame) => {
      if (
        !Predicate.isTagged(frame, "Update") ||
        frame.component !== "WallIdleReturn" ||
        !Predicate.isTagged(frame.message, "WokeDisplay")
      )
        return frame;

      const model: unknown = frame.model;

      return Predicate.isObject(model)
        ? { ...frame, model: { ...model, overlay: "night" } }
        : frame;
    });

    expect(conform({ ...spec, trace: wallIdleTrace(tampered) }).status).toBe("mismatch");
  }).pipe(Effect.provide(verificationRouter)),
);

it.effect.each(["loaded", "failed", "slow"] as const)(
  "wakes once for a late timed reminder with an initial inbox that %s, then re-arms after snooze",
  (initial) =>
    Effect.gen(function* () {
      const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";
      const start = new Date(2026, 11, 12, 22).getTime();

      const iso = (offset: number) =>
        Temporal.Instant.fromEpochMilliseconds(start + offset).toString({ smallestUnit: "second" });

      const existing = {
        reminderId: "1".repeat(64),
        version: null,
        kind: "event" as const,
        title: "Already visible",
        expiresAt: iso(3_600_000),
        dueAt: iso(0),
        appearedAt: null,
        allowedDuringQuietHours: true,
        chore: null,
      };

      const newItem = {
        ...existing,
        reminderId: "2".repeat(64),
        title: "New reminder",
        dueAt: iso(initial === "failed" ? 125_000 : 60_000),
      };

      let read = "initial";
      let polls = 0;

      const transport = HttpClient.make((request, url) =>
        Effect.gen(function* () {
          const respond = (
            data: typeof ReminderInbox.Type | typeof ReminderSettings.Type | DatabaseUnavailable,
            status = 200,
          ) => HttpClientResponse.fromWeb(request, Response.json(data, { status }));

          if (url.pathname.endsWith("/reminders/settings"))
            return respond({
              id,
              version: 1,
              enabled: true,
              eventLeadMinutes: 15,
              chores: false,
              departures: false,
              quietHours: { start: "22:00", end: "07:00" },
              quietExceptions: { event: true, departure: false, chore: false },
            });

          if (!url.pathname.endsWith("/reminders")) return yield* http.execute(request);

          const wakeRead = url.searchParams.has("wakeOnly");

          if (wakeRead) polls++;

          if (!wakeRead && initial === "failed") return respond(new DatabaseUnavailable(), 503);

          if (!wakeRead && initial === "slow") yield* Effect.sleep("130 seconds");

          if (read === "failed") return respond(new DatabaseUnavailable(), 503);

          if (read === "slow") yield* Effect.sleep("6 seconds");
          const changedLead = { ...existing, dueAt: iso(125_000) };

          const snoozed = {
            ...newItem,
            version: "42181081-e714-4740-9ec5-12f16550bf95",
          };

          const items = Match.value(read).pipe(
            Match.when("initial", () => (initial === "loaded" ? [existing] : [])),
            Match.when("denied", () => [{ ...newItem, allowedDuringQuietHours: false }]),
            Match.when("changed-lead", () => [changedLead]),
            Match.when("snoozed", () => [snoozed]),
            Match.orElse(() => [newItem]),
          );

          return respond({ items, quiet: false, timeZone: "UTC" });
        }),
      ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

      const Shell = Html.component({
        name: "ReminderWakeShell",
        model: Schema.Null,
        message: UiSchema.TaggedEnum({}),
      }).make({
        init: () => null,
        update: () => null,
        view: (h) =>
          AppShell(h, {
            props: { route: today, displayId: id, deviceTimeZone: "UTC" },
            slots: { content: h.h1("Household") },
          }),
      });

      const root = document.createElement("div");
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      localStorage.setItem(displayIdStorageKey, id);
      document.body.append(root);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          visibility.mockRestore();
          root.remove();
          localStorage.removeItem(displayIdStorageKey);
        }),
      );

      yield* TestClock.setTime(start);
      yield* BrowserHost.mountEffect(Shell, {}, root, { head: false }).pipe(
        Effect.provideService(HttpClient.HttpClient, transport),
        Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
        Effect.provideService(
          DisplayClient,
          DisplayClient.of({
            get: Effect.never,
            getNightSchedule: Effect.succeed({
              id,
              version: 1,
              enabled: true,
              start: "22:00",
              end: "07:00",
            }),
            save: () => Effect.never,
            saveNightSchedule: () => Effect.never,
            getTodayLayout: Effect.never,
            saveTodayLayout: () => Effect.never,
            changes: Stream.empty,
          }),
        ),
      );
      yield* settle;
      const covered = () => root.querySelector(".wall-night-wake") !== null;

      const show = (value: "visible" | "hidden") =>
        Effect.sync(() => {
          visibility.mockReturnValue(value);
          document.dispatchEvent(new Event("visibilitychange"));
        }).pipe(Effect.andThen(settle));

      const initialText = root.querySelector(".reminder-row")?.textContent;

      if (initial === "loaded") expect(initialText).toContain("Already visible");
      else expect(initialText).toBeUndefined();

      const phase = (uncovered: "awake" | "woken" = "woken") => ({
        state: { phase: covered() ? "covered" : uncovered },
      });

      const trace: Observation[] = [phase("awake")];

      yield* advance(idleMs);
      trace.push(phase());
      expect(covered()).toBe(true);

      if (initial !== "loaded") {
        read = "allowed";
        yield* advance(26_000);
        expect(covered()).toBe(false);
        yield* advance(idleMs);
        expect(covered()).toBe(true);
        yield* advance(21_000);
        expect(covered()).toBe(true);

        return;
      }

      for (const mode of ["failed", "slow", "denied", "changed-lead"]) {
        read = mode;
        yield* advance(20_000);
        yield* advance(6000);
        expect(covered(), mode).toBe(true);
      }

      read = "allowed";

      const priorPolls = polls;

      yield* advance(20_000);
      expect(polls).toBeGreaterThan(priorPolls);
      expect(covered()).toBe(false);
      trace.push({ state: { phase: "covered", appearance: 1, beforeCover: true } });
      trace.push({ state: { ...phase().state, appearance: 1 } });
      expect(root.querySelector(".reminder-row")?.textContent).toContain("New reminder");
      yield* advance(idleMs);
      expect(covered()).toBe(true);
      trace.push(phase());
      yield* advance(20_000);
      expect(covered()).toBe(true);

      read = "snoozed";
      yield* advance(120_000);
      expect(covered()).toBe(false);
      trace.push({ state: { phase: "covered", appearance: 2 } });
      trace.push({ state: { ...phase().state, appearance: 2 } });
      yield* advance(idleMs);
      expect(covered()).toBe(true);
      trace.push(phase());

      if (process.env.FRIDGEDOOR_VERIFY_MODEL) {
        yield* Effect.promise(() => init());
        const spec = wallIdleSpec("WakeReminders");
        const result = conform({ ...spec, trace });

        expect(result.status, JSON.stringify(result)).toBe("conforms");

        const keptCover = trace.map((step, index) =>
          index === 3 ? { state: { phase: "covered", appearance: 1, badRepeat: true } } : step,
        );

        expect(conform({ ...spec, trace: keptCover }).status).toBe("mismatch");
      }

      yield* show("hidden");
      const before = polls;
      yield* advance(21_000);
      expect(polls).toBe(before);
      yield* show("visible");
      expect(covered()).toBe(false);
    }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: AppRoute.print(today) }))),
);
