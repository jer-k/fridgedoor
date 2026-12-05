import type { IcsFeedError } from "@fridgedoor/calendar/sync";
import { Context, type Effect } from "effect";

export class IcsFeedPolicy extends Context.Service<
  IcsFeedPolicy,
  { readonly checkDestination: (address: string) => Effect.Effect<void, IcsFeedError> }
>()("@fridgedoor/server/IcsFeedPolicy") {}
