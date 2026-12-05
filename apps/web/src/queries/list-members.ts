import { Member } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";

export class MembersReadFailed extends Schema.TaggedError<
  MembersReadFailed,
  { readonly brand: unique symbol }
>()("MembersReadFailed", {}) {}

export class ListMembers extends Query.Service<ListMembers>()("tasks/ListMembers", {
  success: Schema.Array(Member),
  error: MembersReadFailed,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () => api.members.list().pipe(Effect.mapError(() => new MembersReadFailed())),
    ),
  );
}
