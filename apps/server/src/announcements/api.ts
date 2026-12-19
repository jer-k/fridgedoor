import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AnnouncementStore } from "./store.ts";

export const AnnouncementsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "announcements",
  Effect.fn(function* (handlers) {
    const store = yield* AnnouncementStore;

    return handlers
      .handle("list", () => store.list())
      .handle("create", ({ payload }) => store.create(payload))
      .handle("update", ({ params, payload }) => store.update(params.announcementId, payload))
      .handle("setPinned", ({ params, payload }) => store.setPinned(params.announcementId, payload))
      .handle("remove", ({ params, query }) => store.remove(params.announcementId, query.version));
  }),
);
