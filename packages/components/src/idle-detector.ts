import { Clock, Effect, Latch, Queue, Schema, Stream } from "effect";
import { Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const ResetKey = Schema.Union([Schema.String, Schema.Int]);

/** Configure the inactivity threshold and control when detection runs. */
export const IdleDetectorProps = Schema.Struct({
  idleAfterMs: Schema.Int.check(Schema.isGreaterThan(0)),
  enabled: Schema.optional(Schema.Boolean),
  resetKey: Schema.optional(ResetKey),
});

/** Input to a headless IdleDetector. */
export type IdleDetectorProps = typeof IdleDetectorProps.Type;

/** Transitions emitted to the consumer as inactivity starts and ends. */
export const IdleDetectorEvents = UiSchema.TaggedEnum({
  BecameIdle: {},
  Woke: { reason: Schema.Literals(["activity", "reset"]) },
});

const TrackingKey = Schema.NullOr(ResetKey);

const IdleModel = UiSchema.TaggedEnum({
  Disabled: {},
  Active: { resetKey: TrackingKey, session: Schema.Natural, startedAt: Schema.Finite },
  Idle: { resetKey: TrackingKey, session: Schema.Natural, activityRevision: Schema.Natural },
});

const isDisabled = IdleModel.is("Disabled");

const isActive = IdleModel.is("Active");

const isIdle = IdleModel.is("Idle");

const IdleMessage = UiSchema.TaggedEnum({
  StartedTracking: { resetKey: TrackingKey, session: Schema.Natural, now: Schema.Finite },
  StoppedTracking: {},
  ObservedActivity: { session: Schema.Natural, now: Schema.Finite },
  CheckedDeadline: {
    session: Schema.Natural,
    lastActivityAt: Schema.Finite,
    activityRevision: Schema.Natural,
  },
});

const millis = (nanos: bigint) => Number(nanos) / 1_000_000;

const readTime = Clock.clockWith((clock) => Effect.map(clock.monotonicTimeNanos, millis));

/** All zones record their latest activity here without dispatching to the UI. */
const makeActivity = Effect.gen(function* () {
  const clock = yield* Clock.Clock;
  const changed = yield* Latch.make();
  let at = -Infinity;
  let revision = 0;

  return {
    record: () => {
      at = millis(clock.monotonicTimeNanosUnsafe());
      revision++;
      changed.openUnsafe();
    },
    sample: () => ({ at, revision }),
    waitAfter: (previous: number) =>
      Effect.suspend(function wait(): Effect.Effect<number> {
        if (revision !== previous) return Effect.succeed(at);

        changed.closeUnsafe();

        return Effect.andThen(changed.await, Effect.suspend(wait));
      }),
  };
});

/** A tracking subscription owns each record so its zones and deadline can share it. */
const sessions = new Map<number, Effect.Success<typeof makeActivity>>();

let nextSession = 0;

const startTracking = (resetKey: typeof TrackingKey.Type) =>
  Stream.callback<typeof IdleMessage.Type>(
    Effect.fnUntraced(function* (queue) {
      const activity = yield* makeActivity;
      const session = nextSession++;

      yield* Effect.acquireRelease(
        Effect.sync(() => sessions.set(session, activity)),
        () => Effect.sync(() => sessions.delete(session)),
      );

      const now = yield* readTime;
      yield* Queue.offer(queue, IdleMessage.StartedTracking({ resetKey, session, now }));
    }),
  );

const activityEvents = [
  "keydown",
  "pointerdown",
  "pointermove",
  "touchstart",
  "touchmove",
  "wheel",
  "click",
  "input",
  "focusin",
  "scroll",
];

const activityOptions = { capture: true, passive: true };

const zoneTags = [...Html.containerTags, ...Html.voidTags] as const;

const ObserveIdleActivity = Mount.make(
  "ObserveIdleActivity",
  { args: { session: Schema.Natural } },
  (zone: HTMLElement, { session }, changes) =>
    Effect.scoped(
      Effect.gen(function* () {
        let record = sessions.get(session)?.record;
        const report = () => record?.();

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            for (const event of activityEvents)
              zone.addEventListener(event, report, activityOptions);
          }),
          () =>
            Effect.sync(() => {
              for (const event of activityEvents)
                zone.removeEventListener(event, report, activityOptions);
            }),
        );

        return yield* Stream.runForEach(changes, ({ session }) =>
          Effect.sync(() => {
            record = sessions.get(session)?.record;
          }),
        ).pipe(Effect.as(Component.noop));
      }),
    ),
);

const waitForDeadline = Effect.fnUntraced(function* (
  session: number,
  startedAt: number,
  idleAfterMs: number,
) {
  const activity = sessions.get(session);

  if (activity === undefined) return yield* Effect.never;

  while (true) {
    const now = yield* readTime;
    const { at, revision } = activity.sample();
    const lastActivityAt = Math.max(startedAt, at);
    const remaining = lastActivityAt + idleAfterMs - now;

    if (remaining <= 0) {
      return IdleMessage.CheckedDeadline({ session, lastActivityAt, activityRevision: revision });
    }

    yield* Effect.sleep(remaining);
  }
});

const waitForActivity = (session: number, revision: number) =>
  Effect.suspend(() => {
    const activity = sessions.get(session);

    return activity === undefined
      ? Effect.never
      : Effect.map(activity.waitAfter(revision), (now) =>
          IdleMessage.ObservedActivity({ session, now }),
        );
  });

const IdleDetectorDef = Html.component({
  name: "IdleDetector",
  props: IdleDetectorProps,
  model: IdleModel,
  message: IdleMessage,
  events: IdleDetectorEvents,
  restore: false,
});

/** Detect inactivity across consumer-rendered zones and report idle and wake transitions. */
export const IdleDetectorNoDeps = IdleDetectorDef.make({
  init: () => IdleModel.Disabled(),
  subscriptions: IdleDetectorDef.subscriptions<Subscription.Subscription<typeof IdleMessage.Type>>(
    ({ model, props }) => {
      if (props.enabled === false) {
        return isDisabled(model)
          ? []
          : [Subscription.make("StopIdleTracking", Stream.make(IdleMessage.StoppedTracking()))];
      }

      const resetKey = props.resetKey ?? null;
      const tracking = Subscription.make("TrackIdleActivity", resetKey, startTracking);

      if (isDisabled(model) || model.resetKey !== resetKey) {
        return [tracking];
      }

      return isIdle(model)
        ? [
            tracking,
            Subscription.make(
              "WaitForIdleActivity",
              [model.session, model.activityRevision],
              ([session, revision]) => Stream.fromEffect(waitForActivity(session, revision)),
            ),
          ]
        : [
            tracking,
            Subscription.make(
              "WaitForIdleDeadline",
              [model.session, model.startedAt, props.idleAfterMs],
              ([session, startedAt, idleAfterMs]) =>
                Stream.fromEffect(waitForDeadline(session, startedAt, idleAfterMs)),
            ),
          ];
    },
  ),
  update: IdleDetectorDef.update({
    StartedTracking: ($, { resetKey, session, now }) => {
      if ($.props.enabled === false || resetKey !== ($.props.resetKey ?? null)) return $.model;

      const next = $.set(IdleModel.Active({ resetKey, session, startedAt: now }));

      return isIdle($.model) ? next.emit(IdleDetectorEvents.Woke({ reason: "reset" })) : next;
    },
    StoppedTracking: ($) => ($.props.enabled === false ? IdleModel.Disabled() : $.model),
    ObservedActivity: ($, { session, now }) => {
      const { model, props } = $;

      if (
        props.enabled === false ||
        !isIdle(model) ||
        model.session !== session ||
        model.resetKey !== (props.resetKey ?? null)
      )
        return model;

      return $.set(IdleModel.Active({ resetKey: model.resetKey, session, startedAt: now })).emit(
        IdleDetectorEvents.Woke({ reason: "activity" }),
      );
    },
    CheckedDeadline: ($, { session, activityRevision }) => {
      const { model, props } = $;

      if (
        props.enabled === false ||
        !isActive(model) ||
        model.session !== session ||
        model.resetKey !== (props.resetKey ?? null)
      )
        return model;

      return $.set(IdleModel.Idle({ resetKey: model.resetKey, session, activityRevision })).emit(
        IdleDetectorEvents.BecameIdle(),
      );
    },
  }),
  parts: (p, model) => {
    const enabled = p.props.enabled !== false;
    const idle = enabled && isIdle(model);

    return {
      idle,
      enabled,
      zone: p.part(zoneTags, (b) => {
        const zone = b.attr("data-idle-zone", "").attr("data-idle", idle ? "" : undefined);

        return enabled && !isDisabled(model)
          ? zone.onMount(ObserveIdleActivity({ session: model.session }))
          : zone;
      }),
    };
  },
});

/** Headless browser inactivity detector with no service Layers to provide. */
export const IdleDetector = IdleDetectorNoDeps;
