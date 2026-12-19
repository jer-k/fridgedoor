import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { HouseholdTimeZoneApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";

export const HouseholdTimeZoneState = Schema.Struct({
  saved: Schema.NullOr(HouseholdTimeZone),
  deviceTimeZone: Schema.String,
  waiting: Schema.Boolean,
  failed: Schema.Boolean,
});

export const RefreshHouseholdTimeZone = Command.make("household/RefreshTimeZone", {}, () =>
  GetHouseholdTimeZone.invalidate(),
);

const Message = UiSchema.TaggedEnum({ RequestedRefresh: {} });

export const HouseholdTimeZoneScope = Html.component({
  name: "HouseholdTimeZoneScope",
  model: Schema.Struct({}),
  message: Message,
  restore: false,
  queries: { setting: { query: GetHouseholdTimeZone, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {
    RequestedRefresh: ($) => $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop)),
  },
  subscriptions: ({ queries: { setting } }) => [
    AsyncResult.isFailure(setting) &&
      !setting.waiting &&
      Subscription.make(
        "retry-household-time-zone",
        Stream.fromEffect(Effect.as(Effect.sleep("30 seconds"), Message.RequestedRefresh())),
      ),
    Subscription.make(
      "household-time-zone-changes",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.RequestedRefresh())),
    ),
    HtmlSubscription.onVisibility((visible) => (visible ? Message.RequestedRefresh() : undefined)),
    HtmlSubscription.onWindow("focus", Message.RequestedRefresh()),
  ],
  parts: (p) => {
    const result = p.queries.setting;
    const saved = Option.getOrNull(AsyncResult.value(result));
    const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return {
      state: {
        saved,
        deviceTimeZone,
        failed: AsyncResult.isFailure(result),
        waiting: result.waiting,
      },
      timeZone: saved === null ? null : (saved.timeZone ?? deviceTimeZone),
      retry: p.part("button", (button) => button.on("click", Message.RequestedRefresh())),
    };
  },
});

export const householdTimeZoneScopeLayer = GetHouseholdTimeZone.layer.pipe(
  Layer.provide(HouseholdTimeZoneApi.layer),
  Layer.provideMerge(HouseholdChanges.layer),
);
