import { FlipClock } from "@fridgedoor/components/flip-clock";
import { IdleDetector } from "@fridgedoor/components/idle-detector";
import { DisplayScreensaver, NightSchedule } from "@fridgedoor/domain/displays";
import { Clock, Effect, Option, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, Router, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import {
  DisplayClient,
  displayCacheStorageKey,
  displayIdStorageKey,
  ensureDisplayId,
  readCachedDisplay,
  readDisplayId,
} from "../display/display-preferences.ts";
import { isNightScheduled } from "#domain/night-schedule";
import {
  readLegacyWallIdleReturn,
  wallIdleMinutes,
  wallIdleStorageKey,
} from "../display/wall-idle-preference.ts";
import {
  CaptureScreensaverKeys,
  CaptureScreensaverWake,
  rememberScreensaverFocus,
} from "../display/demo-screensaver.ts";
import { DisplayScreensaverClient } from "../display/display-screensaver.ts";
import { ReminderWakeOwner } from "./reminder-wake.ts";
import { AppRoute } from "../routes.ts";
import "../components/wall-night-clock.css";

const Availability = Schema.Struct({
  href: Schema.String,
  sequence: Schema.Natural,
  visible: Schema.Boolean,
  unblocked: Schema.Boolean,
  returnToToday: Schema.Boolean,
  schedule: Schema.NullOr(NightSchedule),
  screensaver: Schema.NullOr(DisplayScreensaver),
  timersClear: Schema.Boolean,
});

const WindowSample = Schema.Struct({ key: Schema.String, active: Schema.Boolean });

const Overlay = Schema.NullOr(Schema.Literals(["night", "screensaver"]));

const Model = Schema.Struct({
  availability: Schema.NullOr(Availability),
  window: Schema.NullOr(WindowSample),
  generation: Schema.Natural,
  checking: Schema.Boolean,
  overlay: Overlay,
  coveredSince: Schema.NullOr(Schema.Finite),
});

const Message = UiSchema.TaggedEnum({
  ObservedAvailability: Availability.fields,
  SampledNightWindow: WindowSample.fields,
  BecameIdle: { key: Schema.String },
  FinishedIdleCheck: {
    key: Schema.String,
    overlay: Overlay,
    checkedAt: Schema.NullOr(Schema.Finite),
  },
  WokeForReminder: { coveredSince: Schema.Finite },
  WokeDisplay: {},
});

const WallDisplayEvents = UiSchema.TaggedEnum({ Woke: {} });

const wakeDisplay = WallDisplayEvents.Woke();

export function isWallIdleView(route: typeof AppRoute.Type) {
  return (
    !AppRoute.guards.NotFound(route) &&
    !AppRoute.guards.Home(route) &&
    !AppRoute.guards.Settings(route) &&
    !AppRoute.guards.Admin(route) &&
    route.search.density === "wall"
  );
}

const wallOrigin = (route: typeof AppRoute.Type) =>
  isWallIdleView(route) ? AppRoute.print(route) : null;

/** Kit overlays expose data-open even when their popups are in the top layer. */
const blockers = [
  '[role="dialog"][data-open]',
  '[role="alertdialog"][data-open]',
  '[role="menu"][data-open]',
  "dialog[open]",
  '[data-task-board][aria-busy="true"]',
  "[data-task-dnd][data-dragging]",
  "[data-prevent-idle]",
].join(", ");

function timersClear() {
  return document.querySelector('[data-screensaver-timers="clear"]') !== null;
}

function hasBlocker() {
  return document.querySelector(blockers) !== null;
}

/** The shell also renders in standalone workbench cases. */
const optionalRouter = Effect.map(Effect.serviceOption(Router.Router), Option.getOrUndefined);

const sameAvailability = Schema.toEquivalence(Availability);

type PagePreferences = Pick<typeof Availability.Type, "schedule" | "screensaver">;

const observePage = (
  href: string,
  sequence: number,
  canReturn: boolean,
  preferences: PagePreferences,
) =>
  Stream.callback<ReturnType<typeof Message.ObservedAvailability>>(
    Effect.fnUntraced(function* (queue) {
      if (typeof window === "undefined") return;

      let observing = false;
      let { schedule, screensaver } = preferences;
      let last: typeof Availability.Type | undefined;
      let returnToToday = false;

      const report = () => {
        const visible = document.visibilityState === "visible";

        const allowed =
          visible && (returnToToday || schedule?.enabled === true || screensaver?.enabled === true);

        if (allowed && !observing) {
          observer.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: [
              "data-open",
              "open",
              "aria-busy",
              "data-dragging",
              "data-prevent-idle",
              "data-screensaver-timers",
            ],
          });
        } else if (!allowed && observing) {
          observer.disconnect();
        }

        observing = allowed;

        const next = {
          href,
          sequence,
          visible,
          unblocked: allowed && !hasBlocker(),
          returnToToday,
          schedule,
          screensaver,
          timersClear: screensaver?.enabled === true && timersClear(),
        };

        if (last !== undefined && sameAvailability(last, next)) return;

        last = next;
        Queue.offerUnsafe(queue, Message.ObservedAvailability(next));
      };

      const observer = new MutationObserver(report);

      const readPreferences = () => {
        const id = readDisplayId();

        if (schedule !== null && id !== schedule.id) schedule = null;

        if (screensaver !== null && id !== screensaver.id) screensaver = null;

        returnToToday =
          canReturn && (readCachedDisplay()?.wallIdleReturn ?? readLegacyWallIdleReturn()) === true;
        report();
      };

      const storageChanged = ({ key }: StorageEvent) => {
        if (
          key === null ||
          key === wallIdleStorageKey ||
          key === displayCacheStorageKey ||
          key === displayIdStorageKey
        )
          readPreferences();
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          document.addEventListener("visibilitychange", report);
          window.addEventListener("storage", storageChanged);
          readPreferences();
        }),
        () =>
          Effect.sync(() => {
            observer.disconnect();
            document.removeEventListener("visibilitychange", report);
            window.removeEventListener("storage", storageChanged);
          }),
      );

      const client = yield* Effect.serviceOption(DisplayClient);

      if (Option.isSome(client)) {
        const { get, getNightSchedule, changes } = client.value;

        const refreshSchedule = getNightSchedule.pipe(
          Effect.tap((next) =>
            Effect.sync(() => {
              schedule = readDisplayId() === next.id ? next : null;
              report();
            }),
          ),
          Effect.ignore,
        );

        const photoClient = yield* Effect.serviceOption(DisplayScreensaverClient);

        const refreshScreensaver = Option.isNone(photoClient)
          ? Effect.void
          : ensureDisplayId.pipe(
              Effect.flatMap(photoClient.value.get),
              Effect.tap((next) =>
                Effect.sync(() => {
                  screensaver = readDisplayId() === next.id ? next : null;
                  report();
                }),
              ),
              Effect.ignore,
            );

        const refresh = Effect.all(
          [
            refreshSchedule,
            refreshScreensaver,
            canReturn
              ? get.pipe(Effect.ignore, Effect.andThen(Effect.sync(readPreferences)))
              : Effect.void,
          ],
          { concurrency: "unbounded", discard: true },
        );

        yield* Stream.merge(Stream.succeed("ready"), changes).pipe(
          Stream.runForEach(() => refresh),
          Effect.forkScoped,
        );
      }
    }),
  );

/** Keep the same display's known settings during a week or filter change.
 * Each navigation still gets a new session and rechecks all preferences. */
const observeAvailability = (page: string) =>
  Stream.unwrap(
    Effect.map(optionalRouter, (router) => {
      if (router === undefined) return Stream.empty;
      let preferences: PagePreferences = { schedule: null, screensaver: null };

      return Stream.switchMap(router.changes, ({ url, seq }) => {
        const route = Option.getOrUndefined(AppRoute.parse(url));

        if (route === undefined || route._tag !== page || !isWallIdleView(route))
          return Stream.empty;

        return observePage(
          AppRoute.print(route),
          seq,
          !AppRoute.guards.Today(route),
          preferences,
        ).pipe(
          Stream.tap((report) =>
            Effect.sync(() => {
              preferences = report;
            }),
          ),
        );
      });
    }),
  );

function scheduledWindow(availability: typeof Availability.Type | null) {
  if (availability?.visible !== true || availability.schedule?.enabled !== true) return null;

  const { id, version, start, end } = availability.schedule;
  const key = JSON.stringify([availability.sequence, id, version, start, end]);

  return { key, schedule: availability.schedule };
}

const minute = 60_000;

function observeNightWindow(key: string, schedule: typeof NightSchedule.Type) {
  return Stream.unfold<number | null, boolean, never, never>(null, (previous) =>
    Effect.gen(function* () {
      let now = yield* Clock.currentTimeMillis;
      const bucket = Math.floor(now / minute);

      if (previous === bucket) {
        yield* Effect.sleep((bucket + 1) * minute - now);
        now = yield* Clock.currentTimeMillis;
      }

      return [isNightScheduled(schedule, now), Math.floor(now / minute)] as const;
    }),
  ).pipe(
    Stream.changes,
    Stream.map((active) => Message.SampledNightWindow({ key, active })),
  );
}

function availableScreensaver(availability: typeof Availability.Type | null) {
  if (
    availability?.visible !== true ||
    availability.returnToToday ||
    availability.schedule === null ||
    availability.screensaver?.enabled !== true ||
    availability.screensaver.id !== availability.schedule.id
  )
    return null;

  return availability.screensaver;
}

function eligibleScreensaver(model: typeof Model.Type) {
  const scheduled = scheduledWindow(model.availability);

  return scheduled === null || (scheduled.key === model.window?.key && !model.window.active)
    ? availableScreensaver(model.availability)
    : null;
}

function showingScreensaver(model: typeof Model.Type) {
  if (
    model.overlay !== "screensaver" ||
    model.availability?.unblocked !== true ||
    !model.availability.timersClear
  )
    return null;

  const scheduled = scheduledWindow(model.availability);

  return scheduled !== null && scheduled.key === model.window?.key && model.window.active
    ? null
    : availableScreensaver(model.availability);
}

function idleMode(model: typeof Model.Type) {
  const { availability, window } = model;

  if (availability?.unblocked !== true) return null;

  const scheduled = scheduledWindow(availability);

  if (scheduled !== null) {
    if (scheduled.key !== window?.key) return null;

    if (window.active) return "night";
  }

  if (availability.returnToToday) return "today";

  return availability.timersClear && eligibleScreensaver(model) !== null ? "screensaver" : null;
}

function idleSession(model: typeof Model.Type, route: typeof AppRoute.Type) {
  const mode = idleMode(model);
  const availability = model.availability;

  if (mode === null || availability === null || availability.href !== wallOrigin(route))
    return null;

  const photo = mode === "screensaver" ? availability.screensaver : null;

  const key = JSON.stringify([
    availability.sequence,
    model.generation,
    availableScreensaver(availability),
  ]);

  const idleAfterMs = (photo?.idleSeconds ?? wallIdleMinutes * 60) * 1000;

  return { mode, key, availability, idleAfterMs } as const;
}

class CheckWallIdle extends Command.Service<CheckWallIdle>()("display/CheckWallIdle", {
  args: {
    key: Schema.String,
    sequence: Schema.Natural,
    mode: Schema.Literals(["night", "today", "screensaver"]),
    schedule: Schema.NullOr(NightSchedule),
    view: Schema.optional(Schema.String),
    screensaverId: Schema.NullOr(DisplayScreensaver.fields.id),
    isToday: Schema.Boolean,
  },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(optionalRouter, (router) =>
      Effect.fnUntraced(function* ({
        key,
        sequence,
        mode,
        schedule,
        view,
        screensaverId,
        isToday,
      }) {
        const done = (overlay: typeof Overlay.Type, checkedAt: number | null = null) =>
          Message.FinishedIdleCheck({ key, overlay, checkedAt });

        if (router === undefined) return done(null);

        const unavailable = () =>
          router.location().seq !== sequence ||
          router.blocked() ||
          document.visibilityState !== "visible" ||
          document.querySelector(".app :active") !== null ||
          hasBlocker();

        if (unavailable()) return done(null);

        const now = yield* Clock.currentTimeMillis;

        if (unavailable()) return done(null);

        const night =
          schedule !== null && schedule.id === readDisplayId() && isNightScheduled(schedule, now);

        if (night) return done("night", now);

        if (mode === "night") return done(null);

        if (mode === "screensaver") {
          const returning =
            !isToday &&
            (readCachedDisplay()?.wallIdleReturn ?? readLegacyWallIdleReturn()) === true;

          if (returning || screensaverId !== readDisplayId() || !timersClear()) return done(null);

          rememberScreensaverFocus(document);

          return done("screensaver", now);
        }

        if ((readCachedDisplay()?.wallIdleReturn ?? readLegacyWallIdleReturn()) !== true)
          return done(null);

        yield* router.replace(AppRoute.Today({ search: { view, density: "wall" } }));

        return done(null);
      }),
    ),
  );
}

const FocusWakeButton = Mount.make("FocusWakeButton", {}, (button: HTMLButtonElement) =>
  Effect.sync(() => {
    button.focus({ preventScroll: true });

    return Component.noop;
  }),
);

export const WallIdleReturnNoDeps = Html.component({
  name: "WallIdleReturn",
  props: Schema.Struct({ route: AppRoute }),
  model: Model,
  message: Message,
  events: WallDisplayEvents,
  shares: {
    key: ReminderWakeOwner,
    schema: Schema.Null,
    value: () => null,
    receives: ["WokeForReminder"],
  },
  restore: false,
}).make({
  init: () => ({
    availability: null,
    window: null,
    generation: 0,
    checking: false,
    overlay: null,
    coveredSince: null,
  }),
  subscriptions: ({ props, model }) => {
    const href = wallOrigin(props.route);

    if (href === null) return [];

    const scheduled = scheduledWindow(model.availability);
    const session = idleSession(model, props.route);

    return [
      Subscription.make("ObserveWallIdleAvailability", props.route._tag, observeAvailability),
      scheduled !== null &&
        model.availability?.href === href &&
        Subscription.make("ObserveNightWindow", scheduled.key, (key) =>
          observeNightWindow(key, scheduled.schedule),
        ),
      model.overlay === "night" &&
        session?.mode === "night" &&
        HtmlSubscription.onDocument("keydown", Message.WokeDisplay(), {
          capture: true,
          preventDefault: true,
        }),
    ];
  },
  update: {
    ObservedAvailability: ($, { _tag, ...availability }) => {
      if (wallOrigin($.props.route) !== availability.href) return $.model;

      const { model } = $;

      if (model.availability !== null && sameAvailability(model.availability, availability))
        return model;

      const window = scheduledWindow(availability)?.key === model.window?.key ? model.window : null;
      const next = { ...model, availability, window };
      const previousPhotos = showingScreensaver(model);
      const nextPhotos = showingScreensaver(next);
      const sameVisit = availability.sequence === model.availability?.sequence;

      const samePhotos =
        previousPhotos !== null &&
        nextPhotos !== null &&
        previousPhotos.id === nextPhotos.id &&
        previousPhotos.version === nextPhotos.version;

      const stillDimmed = model.overlay === "night" && idleMode(next) === "night";

      const observed = $.evolve({
        availability,
        window,
        overlay: sameVisit && (samePhotos || stillDimmed) ? model.overlay : null,
      });

      return model.checking
        ? observed
            .evolve({ checking: false, generation: model.generation + 1 })
            .run(Command.interrupt(CheckWallIdle))
        : observed;
    },
    SampledNightWindow: ($, { key, active }) => {
      const { model } = $;

      if (
        scheduledWindow(model.availability)?.key !== key ||
        (model.window?.key === key && model.window.active === active)
      )
        return model;

      const window = { key, active };
      const mode = idleMode({ ...model, window });
      const current = model.overlay;

      const overlay =
        mode === "night" && current === "screensaver" ? "night" : mode === current ? current : null;

      const sampled = $.evolve({ window, overlay });

      return model.checking
        ? sampled
            .evolve({ checking: false, generation: model.generation + 1 })
            .run(Command.interrupt(CheckWallIdle))
        : sampled;
    },
    BecameIdle: ($, { key }) => {
      const session = idleSession($.model, $.props.route);
      const { route } = $.props;

      if ($.model.checking || session?.key !== key || AppRoute.guards.NotFound(route))
        return $.model;

      return $.evolve({ checking: true }).run(
        CheckWallIdle.make({
          key,
          sequence: session.availability.sequence,
          mode: session.mode,
          schedule: session.availability.schedule,
          view: route.search.view,
          screensaverId: session.availability.screensaver?.id ?? null,
          isToday: AppRoute.guards.Today(route),
        }),
      );
    },
    FinishedIdleCheck: ($, { key, overlay, checkedAt }) => {
      if (!$.model.checking || idleSession($.model, $.props.route)?.key !== key) return $.model;

      return $.evolve({
        overlay,
        coveredSince: checkedAt,
        checking: false,
        generation: $.model.generation + 1,
      });
    },
    WokeForReminder: ($, { coveredSince }) =>
      $.model.overlay !== null &&
      $.model.coveredSince === coveredSince &&
      $.model.availability?.href === wallOrigin($.props.route) &&
      $.model.availability.visible &&
      document.visibilityState === "visible"
        ? $.evolve({ overlay: null, coveredSince: null, generation: $.model.generation + 1 }).emit(
            wakeDisplay,
          )
        : $.model,
    WokeDisplay: ($) => {
      const { model } = $;

      const woken = $.evolve({
        overlay: null,
        coveredSince: null,
        checking: false,
        generation: model.generation + 1,
      });

      const next = model.checking ? woken.run(Command.interrupt(CheckWallIdle)) : woken;

      return model.overlay !== null ? next.emit(wakeDisplay) : next;
    },
  },
  parts: (p, model) => {
    const session = idleSession(model, p.props.route);
    const dimmed = model.overlay === "night" && session?.mode === "night";

    const onRoute = model.availability?.href === wallOrigin(p.props.route);
    const screensaver = onRoute ? showingScreensaver(model) : null;

    const watchTimers = onRoute && (screensaver !== null || eligibleScreensaver(model) !== null);

    const active = dimmed || screensaver !== null ? null : session;

    return p.child(IdleDetector, {
      props: {
        enabled: active !== null,
        idleAfterMs: active?.idleAfterMs ?? wallIdleMinutes * 60_000,
        resetKey: active?.key,
      },
      onEmit: {
        BecameIdle: () => (active === null ? undefined : Message.BecameIdle({ key: active.key })),
        Woke: ({ reason }) => (reason === "activity" ? Message.WokeDisplay() : undefined),
      },
      parts: (idle) => ({
        ...idle,
        canHold:
          isWallIdleView(p.props.route) &&
          model.availability !== null &&
          ((model.availability.returnToToday && !AppRoute.guards.Today(p.props.route)) ||
            model.availability.schedule?.enabled === true ||
            model.availability.screensaver?.enabled === true),
        dimmed,
        screensaver,
        watchTimers,
        coveredSince: dimmed || screensaver !== null ? model.coveredSince : null,
        screensaverShell: p.part("div", (shell) =>
          shell.onMount(CaptureScreensaverKeys({}).pipe(Mount.map(() => Message.WokeDisplay()))),
        ),
        screensaverWakeButton: p.part("button", (b) =>
          b
            .on("click", Message.WokeDisplay())
            .onMount(CaptureScreensaverWake({}).pipe(Mount.map(() => Message.WokeDisplay()))),
        ),
        wakeButton: p.part("button", (b) =>
          b.on("click", Message.WokeDisplay()).onMount(FocusWakeButton({})),
        ),
      }),
    });
  },
});

export const wallIdleReturnLayer = CheckWallIdle.layer;

export function WallNightClock<M>(h: Html.H<M>) {
  return FlipClock(h, {
    props: { label: "Local time" },
    view: (clock) => clock.root(h.span.class("wall-night-time")).children(clock.text),
  });
}
