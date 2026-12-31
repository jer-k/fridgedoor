import { GetDisplayAppearance } from "../queries/get-display-appearance.ts";
import {
  DisplayAppearance,
  DisplayId,
  defaultDisplayAppearance,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DisplayAppearanceClient, readCachedAppearance } from "../services/display-appearance.ts";
import { DisplayPairingClient } from "../services/display-pairing.ts";
import { DisplayClient, ensureDisplayId, readDisplayId } from "../services/display-preferences.ts";

const Message = UiSchema.TaggedEnum({
  ObservedDisplay: { id: Schema.NullOr(DisplayId), cached: Schema.NullOr(DisplayAppearance) },
});

const RefreshAppearance = Command.make(
  "display/RefreshAppearance",
  { args: { id: DisplayId } },
  ({ id }) => GetDisplayAppearance.invalidate({ id }),
);

const ObserveDisplay = ensureDisplayId.pipe(
  Effect.match({
    onFailure: () => Message.ObservedDisplay({ id: null, cached: null }),
    onSuccess: (id) => Message.ObservedDisplay({ id, cached: readCachedAppearance(id) }),
  }),
);

export const DisplayAppearanceScope = Html.component({
  name: "DisplayAppearanceScope",
  model: Schema.Struct({
    id: Schema.NullOr(DisplayId),
    cached: Schema.NullOr(DisplayAppearance),
    resolved: Schema.Boolean,
  }),
  message: Message,
  restore: false,
  queries: {
    appearance: {
      query: GetDisplayAppearance,
      args: ({ model }) => (model.id === null ? undefined : { id: model.id }),
      dropPrevious: true,
    },
  },
}).make({
  init: () => {
    const id = readDisplayId();

    return { id, cached: id === null ? null : readCachedAppearance(id), resolved: false };
  },
  subscriptions: ({ model }) => [
    model.id !== null &&
      Subscription.make("ReportDisplayPresence", model.id, (id) =>
        Stream.unwrap(Effect.map(DisplayPairingClient, (client) => client.presence(id))),
      ),
    Subscription.make(
      "ObserveAppearanceDisplay",
      Stream.unwrap(
        Effect.map(
          Effect.serviceOption(DisplayClient),
          Option.match({
            onNone: () => Stream.empty,
            onSome: (client) =>
              Stream.concat(Stream.succeed("ready"), client.changes).pipe(
                Stream.mapEffect(() => ObserveDisplay),
              ),
          }),
        ),
      ),
    ),
  ],
  update: {
    ObservedDisplay: ($, { id, cached }) => {
      const next = $.evolve({ id, cached, resolved: true });

      return id !== null && id === $.model.id
        ? next.run(RefreshAppearance.make({ id }).pipe(Command.asNoop))
        : next;
    },
  },
  parts: (p, { id, cached, resolved }) => {
    const result = p.queries.appearance;
    const saved = AsyncResult.getOrElse(result, () => null);
    const confirmed = AsyncResult.isSuccess(result) && !result.waiting;

    const appearance =
      saved?.id === id && (confirmed || cached === null || cached.version <= saved.version)
        ? saved
        : cached;

    return {
      id,
      unavailable: resolved && id === null,
      appearance: appearance ?? defaultDisplayAppearance,
    };
  },
});

export const displayAppearanceScopeLayer = Layer.merge(
  GetDisplayAppearance.layer.pipe(Layer.provide(DisplayAppearanceClient.layer)),
  DisplayPairingClient.layer,
);
