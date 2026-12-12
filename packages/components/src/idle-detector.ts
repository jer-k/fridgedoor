import { Clock, Effect, Queue, Schema, Stream } from "effect";
import { Mount, Subscription, UiSchema } from "effect/ui";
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
  /** Keep one deadline armed during bursts of activity and check the latest activity when it fires. */
  Active: { resetKey: TrackingKey, lastActivity: Schema.Int, checkingFrom: Schema.Int },
  Idle: { resetKey: TrackingKey },
});

const isDisabled = IdleModel.is("Disabled");

const isActive = IdleModel.is("Active");

const isIdle = IdleModel.is("Idle");

const IdleMessage = UiSchema.TaggedEnum({
  StartedTracking: { resetKey: TrackingKey, now: Schema.Int },
  StoppedTracking: {},
  ObservedActivity: { now: Schema.Int },
  CheckedDeadline: { now: Schema.Int },
});

const millis = (nanos: bigint) => Number(nanos / 1_000_000n);

const readTime = Clock.clockWith((clock) => Effect.map(clock.monotonicTimeNanos, millis));

const activityEvents = [
  "keydown",
  "pointerdown",
  "pointermove",
  "touchstart",
  "touchmove",
  "wheel",
  "click",
  "input",
];

const activityOptions = { capture: true, passive: true };

const ObserveIdleActivity = Mount.makeStream("ObserveIdleActivity", {}, (zone: HTMLElement) =>
  Stream.callback<typeof IdleMessage.cases.ObservedActivity.Type>(
    Effect.fnUntraced(function* (queue) {
      const clock = yield* Clock.Clock;

      const report = () => {
        Queue.offerUnsafe(
          queue,
          IdleMessage.ObservedActivity({ now: millis(clock.monotonicTimeNanosUnsafe()) }),
        );
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          for (const event of activityEvents) zone.addEventListener(event, report, activityOptions);
        }),
        () =>
          Effect.sync(() => {
            for (const event of activityEvents)
              zone.removeEventListener(event, report, activityOptions);
          }),
      );
    }),
    { bufferSize: 1, strategy: "sliding" },
  ),
);

const active = (resetKey: typeof TrackingKey.Type, now: number) =>
  IdleModel.Active({ resetKey, lastActivity: now, checkingFrom: now });

const waitUntil = Effect.fnUntraced(function* (deadline: number) {
  let now = yield* readTime;

  while (now < deadline) {
    yield* Effect.sleep(deadline - now);
    now = yield* readTime;
  }

  return IdleMessage.CheckedDeadline({ now });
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

      if (isDisabled(model) || model.resetKey !== resetKey) {
        return [
          Subscription.make("StartIdleTracking", resetKey, (resetKey) =>
            Stream.fromEffect(
              Effect.map(readTime, (now) => IdleMessage.StartedTracking({ resetKey, now })),
            ),
          ),
        ];
      }

      return isIdle(model)
        ? []
        : [
            Subscription.make(
              "WaitForIdleDeadline",
              model.checkingFrom + props.idleAfterMs,
              (deadline) => Stream.fromEffect(waitUntil(deadline)),
            ),
          ];
    },
  ),
  update: IdleDetectorDef.update({
    StartedTracking: ($, { resetKey, now }) => {
      if ($.props.enabled === false || resetKey !== ($.props.resetKey ?? null)) return $.model;

      const next = $.set(active(resetKey, now));

      return isIdle($.model) ? next.emit(IdleDetectorEvents.Woke({ reason: "reset" })) : next;
    },
    StoppedTracking: ($) => ($.props.enabled === false ? IdleModel.Disabled() : $.model),
    ObservedActivity: ($, { now }) => {
      const { model, props } = $;

      if (
        props.enabled === false ||
        isDisabled(model) ||
        model.resetKey !== (props.resetKey ?? null)
      )
        return model;

      if (isIdle(model)) {
        return $.set(active(model.resetKey, now)).emit(
          IdleDetectorEvents.Woke({ reason: "activity" }),
        );
      }

      return now > model.lastActivity ? $.set({ ...model, lastActivity: now }) : model;
    },
    CheckedDeadline: ($, { now }) => {
      const { model, props } = $;

      if (
        props.enabled === false ||
        !isActive(model) ||
        model.resetKey !== (props.resetKey ?? null)
      )
        return model;

      if (now - model.lastActivity < props.idleAfterMs) {
        return $.set({ ...model, checkingFrom: model.lastActivity });
      }

      return $.set(IdleModel.Idle({ resetKey: model.resetKey })).emit(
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
      zone: p.part(["div", "section", "article", "main", "aside", "nav", "form"], (b) => {
        const zone = b.attr("data-idle-zone", "").attr("data-idle", idle ? "" : undefined);

        return enabled ? zone.onMount(ObserveIdleActivity({})) : zone;
      }),
    };
  },
});

/** Headless browser inactivity detector with no service Layers to provide. */
export const IdleDetector = IdleDetectorNoDeps;
