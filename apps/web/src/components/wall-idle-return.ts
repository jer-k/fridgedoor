import { IdleDetector } from "@fridgedoor/components/idle-detector";
import { Effect, Option, Queue, Schema, Stream } from "effect";
import { Command, Router, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  DisplayClient,
  displayCacheStorageKey,
  displayIdStorageKey,
  readCachedDisplay,
} from "../display/display-preferences.ts";
import {
  readLegacyWallIdleReturn,
  wallIdleMinutes,
  wallIdleStorageKey,
} from "../display/wall-idle-preference.ts";
import { AppRoute } from "../routes.ts";

const IdleAvailability = Schema.Struct({
  href: Schema.String,
  sequence: Schema.Natural,
  enabled: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  ObservedAvailability: IdleAvailability.fields,
  BecameIdle: { sequence: Schema.Natural },
});

const idleOrigin = (route: typeof AppRoute.Type) =>
  (AppRoute.guards.Calendar(route) ||
    AppRoute.guards.Tasks(route) ||
    AppRoute.guards.Lists(route) ||
    AppRoute.guards.Meals(route)) &&
  route.search.density === "wall"
    ? AppRoute.print(route)
    : null;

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

const idleAllowed = () =>
  typeof window !== "undefined" &&
  document.visibilityState === "visible" &&
  (readCachedDisplay()?.wallIdleReturn ?? readLegacyWallIdleReturn()) === true;

const hasBlocker = () => document.querySelector(blockers) !== null;

/** The shell also renders in standalone workbench cases. */
const optionalRouter = Effect.map(Effect.serviceOption(Router.Router), Option.getOrUndefined);

const observePage = (href: string, sequence: number) =>
  Stream.callback<typeof Message.Type>(
    Effect.fnUntraced(function* (queue) {
      if (typeof window === "undefined") return;

      let observing = false;
      let lastEnabled: boolean | undefined;

      const report = () => {
        const enabled = observing && !hasBlocker();

        if (enabled === lastEnabled) return;

        lastEnabled = enabled;
        Queue.offerUnsafe(queue, Message.ObservedAvailability({ href, sequence, enabled }));
      };

      const observer = new MutationObserver(report);

      const update = () => {
        const allowed = idleAllowed();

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
        report();
      };

      const storageChanged = ({ key }: StorageEvent) => {
        if (
          key === null ||
          key === wallIdleStorageKey ||
          key === displayCacheStorageKey ||
          key === displayIdStorageKey
        )
          update();
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          document.addEventListener("visibilitychange", update);
          window.addEventListener("storage", storageChanged);
          update();
        }),
        () =>
          Effect.sync(() => {
            observer.disconnect();
            document.removeEventListener("visibilitychange", update);
            window.removeEventListener("storage", storageChanged);
          }),
      );

      const client = yield* Effect.serviceOption(DisplayClient);

      if (Option.isSome(client)) {
        const { get, changes } = client.value;
        yield* Stream.merge(Stream.succeed("ready"), changes).pipe(
          Stream.runForEach(() => get.pipe(Effect.ignore, Effect.andThen(Effect.sync(update)))),
          Effect.forkScoped,
        );
      }
    }),
  );

/** A new router sequence starts a fresh tracking session, even at the same URL. */
const observeAvailability = (href: string) =>
  Stream.unwrap(
    Effect.map(optionalRouter, (router) =>
      router === undefined
        ? Stream.empty
        : Stream.switchMap(router.changes, ({ url, seq }) => {
            const route = Option.getOrUndefined(AppRoute.parse(url));

            return route !== undefined && idleOrigin(route) === href
              ? observePage(href, seq)
              : Stream.empty;
          }),
    ),
  );

class ReturnToToday extends Command.Service<ReturnToToday>()("display/ReturnToToday", {
  args: { sequence: Schema.Natural, view: Schema.optional(Schema.String) },
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      optionalRouter,
      (router) =>
        ({ sequence, view }) =>
          Effect.suspend(() =>
            router !== undefined &&
            router.location().seq === sequence &&
            !router.blocked() &&
            idleAllowed() &&
            !hasBlocker()
              ? router
                  .replace(AppRoute.Today({ search: { view, density: "wall" } }))
                  .pipe(Effect.asVoid)
              : Effect.void,
          ),
    ),
  );
}

export const WallIdleReturnNoDeps = Html.component({
  name: "WallIdleReturn",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.NullOr(IdleAvailability),
  message: Message,
  restore: false,
}).make({
  init: () => null,
  subscriptions: ({ props }) => {
    const href = idleOrigin(props.route);

    return href === null
      ? []
      : [Subscription.make("ObserveWallIdleAvailability", href, observeAvailability)];
  },
  update: {
    ObservedAvailability: ({ props, model }, { href, sequence, enabled }) =>
      idleOrigin(props.route) === href ? { href, sequence, enabled } : model,
    BecameIdle: ($, { sequence }) => {
      const { model, props } = $;
      const { route } = props;

      if (
        model?.enabled !== true ||
        model.sequence !== sequence ||
        model.href !== idleOrigin(route) ||
        AppRoute.guards.NotFound(route)
      )
        return model;

      return $.run(ReturnToToday.make({ sequence, view: route.search.view }).pipe(Command.asNoop));
    },
  },
  parts: (p, model) => {
    const { route } = p.props;
    const active = model?.enabled === true && model.href === idleOrigin(route) ? model : null;

    return p.child(IdleDetector, {
      props: {
        enabled: active !== null,
        idleAfterMs: wallIdleMinutes * 60_000,
        resetKey: model?.sequence,
      },
      onEmit: {
        BecameIdle: () =>
          active === null ? undefined : Message.BecameIdle({ sequence: active.sequence }),
        Woke: () => undefined,
      },
      parts: (idle) => idle,
    });
  },
});

export const wallIdleReturnLayer = ReturnToToday.layer;
