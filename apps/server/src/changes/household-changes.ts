import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Context, Effect, Layer, PubSub, Stream } from "effect";
import { SqlClient } from "effect/sql";

const makeHouseholdChanges = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const calendar = yield* CalendarStore;
  const bus = yield* Effect.acquireRelease(PubSub.sliding<"changed">(1), PubSub.shutdown);

  const notify = sql.afterCommit(PubSub.publish(bus, "changed").pipe(Effect.asVoid));

  const changes = Stream.unwrap(
    Effect.map(PubSub.subscribe(bus), (subscription) =>
      Stream.merge(calendar.changes, Stream.fromSubscription(subscription)),
    ),
  );

  return { notify, changes };
});

export class HouseholdChanges extends Context.Service<
  HouseholdChanges,
  Effect.Success<typeof makeHouseholdChanges>
>()("@fridgedoor/server/HouseholdChanges") {
  static readonly layer = Layer.effect(this, makeHouseholdChanges);
}
