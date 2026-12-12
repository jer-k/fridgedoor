import { FlipClock } from "@fridgedoor/components/flip-clock";
import { IdleDetector } from "@fridgedoor/components/idle-detector";
import { NightSchedule } from "@fridgedoor/domain/displays";
import { Clock, Effect, Option, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, Router, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import {
  DisplayClient,
  displayCacheStorageKey,
  displayIdStorageKey,
  readCachedDisplay,
  readDisplayId,
} from "../display/display-preferences.ts";
import { isNightScheduled } from "../display/night-schedule.ts";
import {
  readLegacyWallIdleReturn,
  wallIdleMinutes,
  wallIdleStorageKey,
} from "../display/wall-idle-preference.ts";
import { AppRoute } from "../routes.ts";
import "./wall-night-clock.css";

const Availability = Schema.Struct({
  href: Schema.String,
  sequence: Schema.Natural,
  visible: Schema.Boolean,
  unblocked: Schema.Boolean,
  returnToToday: Schema.Boolean,
  schedule: Schema.NullOr(NightSchedule),
});

const WindowSample = Schema.Struct({ key: Schema.String, active: Schema.Boolean });

const Model = Schema.Struct({
  availability: Schema.NullOr(Availability),
  window: Schema.NullOr(WindowSample),
  generation: Schema.Natural,
  dimmed: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  ObservedAvailability: Availability.fields,
  SampledNightWindow: WindowSample.fields,
  BecameIdle: { key: Schema.String },
  FinishedIdleCheck: { key: Schema.String, dim: Schema.Boolean },
  WokeDisplay: {},
});

export function isWallIdleView(route: typeof AppRoute.Type) {
  return (
    !AppRoute.guards.NotFound(route) &&
    !AppRoute.guards.Home(route) &&
    !AppRoute.guards.Settings(route) &&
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

function hasBlocker() {
  return (
    document.querySelector(blockers) !== null ||
    document.activeElement?.matches(
      'input:not([type="button"], [type="checkbox"], [type="radio"], [type="submit"]), select, textarea, [contenteditable]:not([contenteditable="false"])',
    ) === true
  );
}

/** The shell also renders in standalone workbench cases. */
const optionalRouter = Effect.map(Effect.serviceOption(Router.Router), Option.getOrUndefined);

const sameAvailability = Schema.toEquivalence(Availability);

const observePage = (href: string, sequence: number, canReturn: boolean) =>
  Stream.callback<typeof Message.Type>(
    Effect.fnUntraced(function* (queue) {
      if (typeof window === "undefined") return;

      let observing = false;
      let schedule: typeof NightSchedule.Type | null = null;
      let last: typeof Availability.Type | undefined;
      let returnToToday = false;

      const report = () => {
        const visible = document.visibilityState === "visible";
        const allowed = visible && (returnToToday || schedule?.enabled === true);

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
        };

        if (last !== undefined && sameAvailability(last, next)) return;

        last = next;
        Queue.offerUnsafe(queue, Message.ObservedAvailability(next));
      };

      const observer = new MutationObserver(report);

      const readPreferences = () => {
        if (schedule !== null && readDisplayId() !== schedule.id) schedule = null;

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
          document.addEventListener("focusin", report);
          document.addEventListener("focusout", report);
          window.addEventListener("storage", storageChanged);
          readPreferences();
        }),
        () =>
          Effect.sync(() => {
            observer.disconnect();
            document.removeEventListener("visibilitychange", report);
            document.removeEventListener("focusin", report);
            document.removeEventListener("focusout", report);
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

        const refresh = canReturn
          ? Effect.all(
              [
                refreshSchedule,
                get.pipe(Effect.ignore, Effect.andThen(Effect.sync(readPreferences))),
              ],
              {
                concurrency: 2,
                discard: true,
              },
            )
          : refreshSchedule;

        yield* Stream.merge(Stream.succeed("ready"), changes).pipe(
          Stream.runForEach(() => refresh),
          Effect.forkScoped,
        );
      }
    }),
  );

const observeAvailability = (href: string) =>
  Stream.unwrap(
    Effect.map(optionalRouter, (router) =>
      router === undefined
        ? Stream.empty
        : Stream.switchMap(router.changes, ({ url, seq }) => {
            const route = Option.getOrUndefined(AppRoute.parse(url));

            return route !== undefined && wallOrigin(route) === href
              ? observePage(href, seq, !AppRoute.guards.Today(route))
              : Stream.empty;
          }),
    ),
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

function idleMode(model: typeof Model.Type) {
  const { availability, window } = model;

  if (availability?.unblocked !== true) return null;

  const scheduled = scheduledWindow(availability);

  if (scheduled !== null) {
    if (scheduled.key !== window?.key) return null;

    if (window.active) return "night";
  }

  return availability.returnToToday ? "today" : null;
}

function idleSession(model: typeof Model.Type, route: typeof AppRoute.Type) {
  const mode = idleMode(model);
  const availability = model.availability;

  if (mode === null || availability === null || availability.href !== wallOrigin(route))
    return null;

  const key = JSON.stringify([availability.sequence, mode, model.generation]);

  return { mode, key, availability };
}

class CheckWallIdle extends Command.Service<CheckWallIdle>()("display/CheckWallIdle", {
  args: {
    key: Schema.String,
    sequence: Schema.Natural,
    dim: Schema.Boolean,
    schedule: Schema.NullOr(NightSchedule),
    view: Schema.optional(Schema.String),
  },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(optionalRouter, (router) =>
      Effect.fnUntraced(function* ({ key, sequence, dim, schedule, view }) {
        const done = (dim: boolean) => Message.FinishedIdleCheck({ key, dim });

        if (
          router === undefined ||
          router.location().seq !== sequence ||
          router.blocked() ||
          document.visibilityState !== "visible" ||
          document.querySelector(".app :active") !== null ||
          hasBlocker()
        )
          return done(false);

        const now = yield* Clock.currentTimeMillis;

        const night =
          schedule !== null && schedule.id === readDisplayId() && isNightScheduled(schedule, now);

        if (dim) return done(night);

        if (night || (readCachedDisplay()?.wallIdleReturn ?? readLegacyWallIdleReturn()) !== true)
          return done(false);

        yield* router.replace(AppRoute.Today({ search: { view, density: "wall" } }));

        return done(false);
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
  restore: false,
}).make({
  init: () => ({ availability: null, window: null, generation: 0, dimmed: false }),
  subscriptions: ({ props, model }) => {
    const href = wallOrigin(props.route);

    if (href === null) return [];

    const scheduled = scheduledWindow(model.availability);
    const session = idleSession(model, props.route);

    return [
      Subscription.make("ObserveWallIdleAvailability", href, observeAvailability),
      scheduled !== null &&
        model.availability?.href === href &&
        Subscription.make("ObserveNightWindow", scheduled.key, (key) =>
          observeNightWindow(key, scheduled.schedule),
        ),
      model.dimmed &&
        session?.mode === "night" &&
        HtmlSubscription.onDocument("keydown", Message.WokeDisplay(), {
          capture: true,
          preventDefault: true,
        }),
    ];
  },
  update: {
    ObservedAvailability: ($, { href, sequence, visible, unblocked, returnToToday, schedule }) => {
      if (wallOrigin($.props.route) !== href) return $.model;

      const availability = { href, sequence, visible, unblocked, returnToToday, schedule };
      const previous = $.model.availability;

      const window =
        scheduledWindow(availability)?.key === $.model.window?.key ? $.model.window : null;

      const dimmed =
        $.model.dimmed && previous?.sequence === sequence && unblocked && window?.active === true;

      return $.evolve({ availability, window, dimmed });
    },
    SampledNightWindow: ($, { key, active }) => {
      if (scheduledWindow($.model.availability)?.key !== key) return $.model;

      return $.evolve({ window: { key, active }, dimmed: $.model.dimmed && active });
    },
    BecameIdle: ($, { key }) => {
      const session = idleSession($.model, $.props.route);
      const { route } = $.props;

      if (session?.key !== key || AppRoute.guards.NotFound(route)) return $.model;

      return $.run(
        CheckWallIdle.make({
          key,
          sequence: session.availability.sequence,
          dim: session.mode === "night",
          schedule: session.availability.schedule,
          view: route.search.view,
        }),
      );
    },
    FinishedIdleCheck: ($, { key, dim }) => {
      if (idleSession($.model, $.props.route)?.key !== key) return $.model;

      return $.evolve({ dimmed: dim, generation: $.model.generation + 1 });
    },
    WokeDisplay: ($) => $.evolve({ dimmed: false, generation: $.model.generation + 1 }),
  },
  parts: (p, model) => {
    const session = idleSession(model, p.props.route);
    const dimmed = model.dimmed && session?.mode === "night";
    const active = dimmed ? null : session;

    return p.child(IdleDetector, {
      props: {
        enabled: active !== null,
        idleAfterMs: wallIdleMinutes * 60_000,
        resetKey: active?.key,
      },
      onEmit: {
        BecameIdle: () => (active === null ? undefined : Message.BecameIdle({ key: active.key })),
        Woke: ({ reason }) => (reason === "activity" ? Message.WokeDisplay() : undefined),
      },
      parts: (idle) => ({
        ...idle,
        dimmed,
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
