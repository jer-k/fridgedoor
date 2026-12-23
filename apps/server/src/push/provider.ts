import type { PushCredentials } from "@fridgedoor/domain/web-push";
import { Context, Layer, type Effect } from "effect";

export type Delivery = "accepted" | "expired" | "failed";

export type NotificationKind = "test" | "calendar" | "tasks" | "reminders";

export interface Sender {
  readonly publicKey: string;
  readonly nextPoll: Effect.Effect<void>;
  readonly send: (
    subscription: typeof PushCredentials.Type,
    kind: NotificationKind,
    ttl: number,
  ) => Effect.Effect<Delivery>;
}

export class PushProvider extends Context.Service<PushProvider, Sender | null>()(
  "@fridgedoor/server/PushProvider",
) {
  static readonly disabled = Layer.succeed(this, null);
}
