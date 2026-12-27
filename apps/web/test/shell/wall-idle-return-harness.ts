import { assert, expect } from "@effect/vitest";
import { Clock, Effect, Latch, Predicate, Queue, Scheduler, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { MessageLog, Router, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { DemoScreensaver } from "../../src/display/demo-screensaver.ts";
import { DisplayClient, displayIdStorageKey } from "../../src/display/display-preferences.ts";
import { DisplayScreensaverClient } from "../../src/display/display-screensaver.ts";
import { wallIdleStorageKey } from "../../src/display/wall-idle-preference.ts";
import { AppRoute } from "../../src/routes.ts";
import { WallHold, wallHoldKey } from "../../src/shell/wall-hold.ts";
import { WallIdleReturnNoDeps, wallIdleReturnLayer } from "../../src/shell/wall-idle-return.ts";

import type { FinishedIdleCheck } from "./wall-idle-return-trace.ts";

export const verificationTasks = AppRoute.Tasks({ search: { density: "wall" } });

export const verificationToday = AppRoute.Today({ search: { density: "wall" } });

export const verificationSettings = AppRoute.Settings({ search: { density: "wall" } });

const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const Message = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

const Wall = Html.component({
  name: "VerificationWall",
  props: Schema.Struct({ route: AppRoute }),
  model: AppRoute,
  message: Message,
}).make({
  init: ({ props }) => props.route,
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => Message.ChangedRoute({ route })),
  ],
  update: { ChangedRoute: (_, { route }) => route },
  view: (h, route) =>
    WallIdleReturnNoDeps(h, {
      props: { route },
      view: (idle) => {
        const app = h.div
          .class("app")
          .attr("inert", idle.dimmed || idle.screensaver ? "" : undefined);

        return idle
          .screensaverShell(h.div)
          .attr("data-watch-timers", String(idle.watchTimers))
          .children(
            (idle.enabled ? idle.zone(app) : app).children(
              h.h1("Household"),
              idle.canHold && WallHold(h, { key: wallHoldKey(route) }),
            ),
            idle.dimmed && idle.wakeButton(h.button.attr("data-night", "")).children("Wake clock"),
            idle.screensaver !== null &&
              DemoScreensaver(h, {
                props: { slideSeconds: idle.screensaver.slideSeconds },
                slots: {
                  wake: idle.screensaverWakeButton(h.button).children("Wake slideshow"),
                },
              }),
          );
      },
    }),
});

const settle = Effect.promise(() => setImmediate());

const advance = (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(settle));

export const mountVerifiedWall = Effect.fnUntraced(function* ({
  returning = false,
  photos = true,
  start = new Date(2026, 11, 12, 21, 57),
} = {}) {
  yield* TestClock.setTime(start.getTime());
  const router = yield* Router.Router;
  const clock = yield* Clock.Clock;
  const checked = yield* Latch.make();
  const release = yield* Latch.make();
  const changes = yield* Queue.unbounded<"changed">();
  let photoEnabled = photos;
  let photoVersion = 1;
  let pauseNextCheck = false;
  let delayClockRead = false;

  const checkedRouter = {
    ...router,
    blocked: () => {
      if (pauseNextCheck) {
        pauseNextCheck = false;
        delayClockRead = true;
      }

      return router.blocked();
    },
  };

  const checkedClock = {
    ...clock,
    currentTimeMillis: Effect.suspend(() => {
      if (!delayClockRead) return clock.currentTimeMillis;

      delayClockRead = false;

      return checked.open.pipe(
        Effect.andThen(release.await),
        Effect.andThen(clock.currentTimeMillis),
      );
    }),
  };

  const frames: MessageLog.WireEntry[] = [];

  const log = yield* MessageLog.makeEncoded((batch) =>
    Effect.sync(() => {
      frames.push(...batch);
    }),
  );

  let controlled: BrowserHost.Controllable | undefined;

  const root = document.createElement("main");
  const blocker = document.createElement("dialog");
  const timers = document.createElement("span");
  timers.setAttribute("data-screensaver-timers", "clear");
  document.body.append(root, blocker, timers);
  localStorage.setItem(displayIdStorageKey, id);
  localStorage.setItem(wallIdleStorageKey, String(returning));

  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      visibility.mockRestore();
      root.remove();
      blocker.remove();
      timers.remove();
      localStorage.removeItem(displayIdStorageKey);
      localStorage.removeItem(wallIdleStorageKey);
    }),
  );

  yield* BrowserHost.mountEffect(Wall, Router.props(AppRoute), root, { head: false }).pipe(
    Effect.provide(wallIdleReturnLayer),
    Effect.provideService(Router.Router, checkedRouter),
    Effect.provideService(Clock.Clock, checkedClock),
    Effect.provideService(MessageLog.MessageLog, log),
    Effect.provideService(BrowserHost.Controllables, {
      register: (mounted) => {
        controlled = mounted;

        return () => {
          controlled = undefined;
        };
      },
    }),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    Effect.provideService(DisplayClient, {
      get: Effect.succeed({
        id,
        version: 1,
        launch: "tasks",
        density: "wall",
        wallIdleReturn: returning,
      } as const),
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
      changes: Stream.fromQueue(changes),
    }),
    Effect.provideService(DisplayScreensaverClient, {
      get: () =>
        Effect.sync(() => ({
          id,
          version: photoVersion,
          enabled: photoEnabled,
          idleSeconds: 120,
          slideSeconds: 30,
        })),
      save: () => Effect.never,
    }),
  );

  yield* settle;

  return {
    frames,
    root,
    advance,
    page: () => router.location().url,
    overlay: () =>
      root.querySelector("[data-night]")
        ? "night"
        : root.querySelector(".demo-screensaver")
          ? "screensaver"
          : "none",
    navigate: (route: typeof AppRoute.Type) => router.push(route).pipe(Effect.andThen(settle)),
    dialog: (open: boolean) =>
      Effect.sync(() => blocker.toggleAttribute("open", open)).pipe(Effect.andThen(settle)),
    timers: (clear: boolean) =>
      Effect.sync(() =>
        timers.setAttribute("data-screensaver-timers", clear ? "clear" : "blocked"),
      ).pipe(Effect.andThen(settle)),
    hidden: (hidden: boolean) =>
      Effect.sync(() => {
        visibility.mockReturnValue(hidden ? "hidden" : "visible");
        document.dispatchEvent(new Event("visibilitychange"));
      }).pipe(Effect.andThen(settle)),
    photos: (enabled: boolean) =>
      Effect.sync(() => {
        photoEnabled = enabled;
        photoVersion++;
        Queue.offerUnsafe(changes, "changed");
      }).pipe(Effect.andThen(settle)),
    delayCheck: Effect.sync(() => {
      checked.closeUnsafe();
      release.closeUnsafe();
      pauseNextCheck = true;
    }),
    checked: checked.await,
    release: release.open.pipe(Effect.andThen(settle)),
    dispatch: Effect.fnUntraced(function* (message: typeof FinishedIdleCheck.Type) {
      const mounted = frames.find(
        (frame) => Predicate.isTagged(frame, "Mounted") && frame.component === "WallIdleReturn",
      );

      if (!Predicate.isTagged(mounted, "Mounted")) throw new Error("WallIdleReturn did not mount");
      const instance = controlled?.instance(mounted.instance);
      assert.isDefined(instance);
      const result = yield* instance.dispatch(message);
      expect(Predicate.isTagged(result, "Failed")).toBe(false);
      yield* settle;
    }),
  };
});
