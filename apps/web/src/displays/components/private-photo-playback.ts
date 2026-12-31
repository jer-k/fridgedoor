import { DisplayId, DisplayVersion } from "@fridgedoor/domain/displays";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import {
  allowsPrivatePhotos,
  observePrivatePhotos,
  privatePhotoRequests,
} from "../services/private-photo-access.ts";
import { decodePhoto } from "../services/private-photo-images.ts";
import {
  readSlide,
  withPhotoApproval,
  type PrivatePhotoCollection,
} from "../services/private-photo-store.ts";

const playbackArgs = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  slideSeconds: Schema.Int.check(Schema.isGreaterThan(0)),
});

export function approvedCollection(
  collection: PrivatePhotoCollection | null,
  id: string,
  version: number,
) {
  return collection?.displayId === id && collection.approvedVersion === version ? collection : null;
}

function playPrivatePhotos(
  canvas: HTMLCanvasElement,
  { id, version, slideSeconds }: typeof playbackArgs.Type,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const view = canvas.ownerDocument.defaultView;
      const context = canvas.getContext("2d", { alpha: false });

      if (view === null || context === null) return;

      const pictures = privatePhotoRequests();
      let slide = 0;
      let displayedSelection: string | undefined;
      let nextPicture: (() => Promise<void>) | undefined;
      let decoding = false;

      const clear = () => {
        canvas.hidden = true;
        canvas.width = 0;
        canvas.height = 0;
        displayedSelection = undefined;
      };

      const drawLatest = async () => {
        if (decoding) return;

        decoding = true;

        try {
          while (nextPicture !== undefined) {
            const draw = nextPicture;
            nextPicture = undefined;
            await draw();
          }
        } finally {
          decoding = false;
        }
      };

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          nextPicture = undefined;
          pictures.invalidate();
          clear();
        }),
      );

      const access = yield* observePrivatePhotos(
        canvas,
        id,
        false,
        ({ capability, storage, checking }) => {
          const signal = pictures.start();
          const collection = storage?.collection ?? null;

          const approved = approvedCollection(
            collection === "invalid" ? null : collection,
            id,
            version,
          );

          if (checking || approved === null || !allowsPrivatePhotos(capability, id, version)) {
            nextPicture = undefined;
            clear();

            return;
          }

          if (displayedSelection !== approved.selection) clear();

          nextPicture = async () => {
            try {
              const photo = await readSlide(
                AbortSignal.any([signal, AbortSignal.timeout(5000)]),
                approved,
                slide,
              );

              if (photo === undefined) {
                if (!signal.aborted) clear();

                return;
              }

              const image = await decodePhoto(photo, signal, true);

              try {
                const stored = await withPhotoApproval(
                  AbortSignal.any([signal, AbortSignal.timeout(5000)]),
                  approved,
                  () => {
                    if (
                      signal.aborted ||
                      !allowsPrivatePhotos(access?.current() ?? null, id, version)
                    ) {
                      if (!signal.aborted) clear();

                      return;
                    }

                    canvas.width = image.width;
                    canvas.height = image.height;
                    context.drawImage(image, 0, 0);
                    displayedSelection = approved.selection;
                    canvas.hidden = false;
                  },
                );

                if (!stored && !signal.aborted) clear();
              } finally {
                image.close();
              }
            } catch {
              if (!signal.aborted) clear();
            }
          };

          void drawLatest();
        },
      );

      if (access === null) return;

      const timer = view.setInterval(() => {
        slide++;
        access.refreshWhileAllowed();
      }, slideSeconds * 1000);

      yield* Effect.addFinalizer(() => Effect.sync(() => view.clearInterval(timer)));

      return yield* Effect.never;
    }),
  );
}

export const PlayPrivatePhotos = Mount.make(
  "PlayPrivatePhotos",
  { args: playbackArgs },
  (canvas: HTMLCanvasElement, _initial, changes) =>
    changes.pipe(
      Stream.switchMap((args) => Stream.fromEffect(playPrivatePhotos(canvas, args))),
      Stream.runDrain,
      Effect.as(Component.noop),
    ),
);
