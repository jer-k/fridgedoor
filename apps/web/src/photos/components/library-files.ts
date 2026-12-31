import { Effect, Queue, Result, Redacted, Schema, Stream } from "effect";
import { Base64 } from "effect/encoding";
import { Mount } from "effect/ui";
import { decodePhoto, encodePhoto } from "#displays/services/private-photo-images";
import { PhotoLibraryApi } from "#api/services/api";

export const files = Schema.Redacted(Schema.Array(Schema.instanceOf(File)));

export const ChooseFiles = Mount.makeStream("ChooseLibraryFiles", {}, (element: HTMLElement) =>
  Stream.callback<typeof files.Type>((queue) =>
    Effect.callback<never>((_, signal) => {
      const picker = element.ownerDocument.createElement("input");
      picker.type = "file";
      picker.multiple = true;
      picker.accept = "image/jpeg,.jpg,.jpeg";
      picker.addEventListener(
        "change",
        () => {
          if (picker.files?.length)
            Queue.offerUnsafe(queue, Redacted.make(Array.from(picker.files)));
          picker.value = "";
        },
        { signal },
      );
      element.addEventListener(
        "click",
        (event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("button:enabled:not([aria-disabled=true])")
          )
            picker.click();
        },
        { signal },
      );
    }),
  ),
);

/** Only pixels leave this browser. Release each full-size image before opening the next one. */
export async function prepareUpload(file: File, signal: AbortSignal) {
  const image = await decodePhoto(file, signal, false);
  const canvas = document.createElement("canvas");

  try {
    const context = canvas.getContext("2d", { alpha: false });

    if (!context) throw new Error("Canvas unavailable");
    const data = await encodePhoto(canvas, context, image, signal);

    return Redacted.make(Base64.encode(new Uint8Array(data)));
  } finally {
    image.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export const ShowThumbnail = Mount.makeStream(
  "LibraryThumbnail",
  { args: { id: Schema.String } },
  (canvas: HTMLCanvasElement, { id }) =>
    Stream.callback<void, never, PhotoLibraryApi>((queue) =>
      Effect.gen(function* () {
        const { photoLibrary } = yield* PhotoLibraryApi;

        const result = yield* photoLibrary.thumbnail({ payload: { photoId: id } }).pipe(
          Effect.timeout("8 seconds"),
          Effect.flatMap(({ jpeg }) =>
            Effect.tryPromise(async (signal) => {
              const raw = Uint8Array.from(atob(Redacted.value(jpeg)), (letter) =>
                letter.charCodeAt(0),
              );

              const image = await decodePhoto(raw.buffer, signal, true);

              try {
                const context = canvas.getContext("2d");

                if (!context) throw new Error("Canvas unavailable");
                canvas.width = image.width;
                canvas.height = image.height;
                context.drawImage(image, 0, 0);
              } finally {
                image.close();
              }
            }),
          ),
          Effect.result,
        );

        if (Result.isFailure(result)) Queue.offerUnsafe(queue, undefined);
      }),
    ),
);
