import {
  ListKitchenTimers,
  monotonicMillis,
  type TimedKitchenTimerList,
} from "#queries/kitchen-timers";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { KitchenTimersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { timerDeadlineMillis, timerDisplay } from "./timer-display.ts";

const Message = UiSchema.TaggedEnum({
  ReachedTimerDeadline: { now: Schema.Finite },
  ReceivedHouseholdChange: {},
});

const RefreshFinishedTimers = Command.make("kitchen-timers/RefreshFinishedTimers", {}, () =>
  ListKitchenTimers.invalidate(),
);

function nextDeadline(snapshot: TimedKitchenTimerList | null, now: number) {
  if (snapshot === null) return Infinity;

  const sampled = Math.max(now, snapshot.receivedAtMs);
  let next = Infinity;

  for (const timer of snapshot.timers) {
    if (timer.state !== "running") continue;

    const deadline = timerDeadlineMillis(timer, snapshot);

    if (deadline > sampled) next = Math.min(next, deadline);
  }

  return next;
}

const sampleAtDeadline = (deadline: number) =>
  Stream.fromEffect(
    Effect.gen(function* () {
      let now = yield* monotonicMillis;

      while (now < deadline) {
        yield* Effect.sleep(Math.ceil(deadline - now));
        now = yield* monotonicMillis;
      }

      return Message.ReachedTimerDeadline({ now });
    }),
  );

export const FinishedTimersNoDeps = Html.component({
  name: "FinishedTimers",
  props: Schema.Struct({
    refreshOnHouseholdChange: Schema.Boolean,
    screensaverGuard: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({ now: Schema.Finite }),
  message: Message,
  restore: false,
  queries: {
    timers: { query: ListKitchenTimers, args: () => ({}) },
  },
}).make({
  init: () => ({ now: 0 }),
  update: {
    ReachedTimerDeadline: ($, { now }) => $.evolve({ now: Math.max(now, $.model.now) }),
    ReceivedHouseholdChange: ($) => $.run(RefreshFinishedTimers.make().pipe(Command.asNoop)),
  },
  subscriptions: ({ model, props, queries }) => {
    const deadline = nextDeadline(
      AsyncResult.getOrElse(queries.timers, () => null),
      model.now,
    );

    return [
      Number.isFinite(deadline) &&
        Subscription.make("next-timer-deadline", deadline, sampleAtDeadline),
      props.refreshOnHouseholdChange &&
        Subscription.make(
          "household-changes",
          Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
        ),
    ];
  },
  view: (h, { now }) => {
    const snapshot = AsyncResult.getOrElse(h.queries.timers, () => null);
    const finished = timerDisplay(snapshot, now).filter(({ state }) => state === "expired").length;

    if (h.props.screensaverGuard === true) {
      return h.span.attrs({
        hidden: "",
        "data-screensaver-timers":
          AsyncResult.isSuccess(h.queries.timers) && finished === 0 ? "clear" : "blocked",
      });
    }

    return FinishedTimerCount(h, finished);
  },
});

export function FinishedTimerCount<M>(h: Html.H<M>, finished: number) {
  return finished === 0
    ? h.text("")
    : h.strong
        .class("wall-night-finished-timers")
        .children(finished === 1 ? "1 timer finished" : `${finished} timers finished`);
}

export const FinishedTimers = FinishedTimersNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(ListKitchenTimers.layer, HouseholdChanges.layer).pipe(
      Layer.provide(KitchenTimersApi.layer),
    ),
  ),
);
