import { DisplayId, DisplayVersion } from "@fridgedoor/domain/displays";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import {
  allowsPrivatePhotos,
  observePrivatePhotos,
  privatePhotoRequests,
} from "./private-photo-access.ts";
import { decodePhoto } from "./private-photo-images.ts";
import type { PrivatePhotoCollection } from "./private-photo-store.ts";

const playbackArgs = {
  id: DisplayId,
  version: DisplayVersion,
  slideSeconds: Schema.Int.check(Schema.isGreaterThan(0)),
};

export function approvedCollection(
  collection: PrivatePhotoCollection | null,
  id: string,
  version: number,
) {
  return collection?.displayId === id && collection.approvedVersion === version ? collection : null;
}

export const PlayPrivatePhotos = Mount.make(
  "PlayPrivatePhotos",
  { args: playbackArgs },
  (canvas: HTMLCanvasElement, _initial, changes) =>
    changes.pipe(
      Stream.switchMap(({ id, version, slideSeconds }) =>
        Stream.fromEffect(
          Effect.scoped(
            Effect.gen(function* () {
              const view = canvas.ownerDocument.defaultView;
              const context = canvas.getContext("2d", { alpha: false });

              if (view === null || context === null) return;

              const pictures = privatePhotoRequests();
              let slide = 0;

              const clear = () => {
                canvas.hidden = true;
                canvas.width = 0;
                canvas.height = 0;
              };

              yield* Effect.addFinalizer(() =>
                Effect.sync(() => {
                  pictures.invalidate();
                  clear();
                }),
              );

              const access = yield* observePrivatePhotos(
                canvas,
                id,
                false,
                ({ capability, collection }) => {
                  const signal = pictures.start();
                  const approved = approvedCollection(collection, id, version);
                  const photo = approved?.photos[slide % approved.photos.length];

                  if (photo === undefined || !allowsPrivatePhotos(capability, id, version)) {
                    clear();

                    return;
                  }

                  void decodePhoto(photo, signal, true)
                    .then((image) => {
                      try {
                        if (
                          signal.aborted ||
                          !allowsPrivatePhotos(access?.current() ?? null, id, version)
                        )
                          return;

                        canvas.width = image.width;
                        canvas.height = image.height;
                        context.drawImage(image, 0, 0);
                        canvas.hidden = false;
                      } finally {
                        image.close();
                      }
                    })
                    .catch(() => {
                      if (!signal.aborted) clear();
                    });
                },
              );

              if (access === null) return;

              const timer = view.setInterval(() => {
                slide++;
                void access.refresh(false);
              }, slideSeconds * 1000);

              yield* Effect.addFinalizer(() => Effect.sync(() => view.clearInterval(timer)));
              yield* Effect.never;
            }),
          ),
        ),
      ),
      Stream.runDrain,
      Effect.as(Component.noop),
    ),
);
