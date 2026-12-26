import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { PhotoLibraryStore } from "./store.ts";

export const PhotoLibraryHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "photoLibrary",
  Effect.fn(function* (handlers) {
    const store = yield* PhotoLibraryStore;

    return handlers
      .handle("library", () => store.list)
      .handle("change", ({ payload }) => store.change(payload.revision, payload.change))
      .handle("upload", ({ payload }) => store.upload(payload))
      .handle("thumbnail", ({ payload }) => store.thumbnail(payload.photoId));
  }),
);

export const WallPhotosHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "wallPhotos",
  Effect.fn(function* (handlers) {
    const store = yield* PhotoLibraryStore;

    return handlers
      .handle("offer", ({ payload }) => store.offer(payload))
      .handle("accept", ({ payload }) => store.accept(payload))
      .handle("album", ({ payload }) => store.album(payload))
      .handle("slide", ({ payload }) => store.slide(payload))
      .handle("stop", ({ payload }) => store.stop(payload));
  }),
);
