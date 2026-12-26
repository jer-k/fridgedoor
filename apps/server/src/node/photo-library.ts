import { PhotoRejected } from "@fridgedoor/domain/photos";
import { Effect, Layer, Option, Redacted, Semaphore } from "effect";
import { PhotoProcessor } from "../photos/access.ts";
import { privateInstallation } from "./private-photos.ts";

const rejected = () => new PhotoRejected({ reason: "image" });

async function prepare(input: Redacted.Redacted<string>) {
  const text = Redacted.value(input);
  const buffer = Buffer.from(text, "base64");

  if (
    buffer.length > 1024 * 1024 ||
    buffer[0] !== 255 ||
    buffer[1] !== 216 ||
    buffer[2] !== 255 ||
    buffer.toString("base64") !== text
  )
    throw rejected();

  const { default: sharp } = await import("sharp");

  const image = sharp(buffer, {
    limitInputPixels: 24_000_000,
    failOn: "warning",
    autoOrient: true,
  });

  const metadata = await image.metadata();

  if (
    metadata.format !== "jpeg" ||
    Math.max(metadata.width, metadata.height) > 8192 ||
    (metadata.pages ?? 1) !== 1
  )
    throw rejected();

  const resize = (size: number, quality: number) =>
    image
      .clone()
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality })
      .timeout({ seconds: 5 })
      .toBuffer();

  let slide = await resize(1600, 82);

  if (slide.length > 512 * 1024) slide = await resize(1080, 70);
  const thumbnail = await resize(192, 70);

  if (slide.length > 512 * 1024 || thumbnail.length > 32 * 1024) throw rejected();

  return { slide: slide.toString("base64"), thumbnail: thumbnail.toString("base64") };
}

/** Hold the decoder permit until libvips finishes, even after a client disconnect. */
export const nodePhotoLibrary = (env?: Record<string, string>) =>
  Layer.effect(
    PhotoProcessor,
    Effect.gen(function* () {
      if (!(yield* privateInstallation("FRIDGEDOOR_PHOTO_LIBRARY_ENABLED", env))) return null;
      const permits = yield* Semaphore.make(1);

      return (input: Redacted.Redacted<string>) =>
        Effect.tryPromise({ try: () => prepare(input), catch: rejected }).pipe(
          permits.withPermitsIfAvailable(1),
          Effect.uninterruptible,
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.fail(new PhotoRejected({ reason: "busy" })),
              onSome: Effect.succeed,
            }),
          ),
        );
    }),
  );
