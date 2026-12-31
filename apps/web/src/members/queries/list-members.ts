import { Member } from "@fridgedoor/domain/members";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { MembersApi } from "#api/services/api";
import {
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

export class MembersReadFailed extends Schema.TaggedError<
  MembersReadFailed,
  { readonly brand: unique symbol }
>()("MembersReadFailed", readFailureKindFields) {}

export class ListMembers extends Query.Service<ListMembers>()("tasks/ListMembers", {
  success: Schema.Array(Member),
  error: MembersReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MembersApi,
      (api) => () =>
        api.members.list().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError((error) => new MembersReadFailed(readFailureKind(error))),
        ),
    ),
  );
}
