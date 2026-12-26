export const photoLimit = 200;

const albumBytes = 64 * 1024 * 1024;

const inputBytes = 12 * 1024 * 1024;

const inputSide = 8192;

const inputPixels = 24_000_000;

export const storedBytes = 512 * 1024;

const storedSide = 1600;

const encodes = [
  [storedSide, 0.8],
  [storedSide, 0.6],
  [storedSide, 0.42],
  [1024, 0.6],
  [640, 0.45],
] as const;

/** Read the JPEG frame before handing compressed bytes to the browser decoder. */
export function jpegDimensions(bytes: Uint8Array) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 4 || header.getUint16(0) !== 0xffd8) return null;

  let offset = 2;

  while (offset + 4 <= bytes.length && bytes[offset++] === 0xff) {
    while (bytes[offset] === 0xff) offset++;

    const marker = bytes[offset++];

    if (
      marker === undefined ||
      marker < 0xc0 ||
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0xda
    )
      break;

    if (offset + 2 > bytes.length) break;

    const length = header.getUint16(offset);

    if (length < 2 || offset + length > bytes.length) break;

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8 || bytes[offset + 2] !== 8) break;

      const height = header.getUint16(offset + 3);
      const width = header.getUint16(offset + 5);
      const components = bytes[offset + 7];

      return width > 0 &&
        height > 0 &&
        (components === 1 || components === 3) &&
        length === 8 + 3 * components
        ? { width, height }
        : null;
    }

    if (marker <= 0xcf && marker !== 0xc4) break;

    offset += length;
  }

  return null;
}

/** Both imported and stored photos must pass byte and pixel checks before decoding. */
export async function decodePhoto(photo: Blob | ArrayBuffer, signal: AbortSignal, stored: boolean) {
  signal.throwIfAborted();

  const sizeInBytes = photo instanceof Blob ? photo.size : photo.byteLength;

  if (sizeInBytes > (stored ? storedBytes : inputBytes))
    throw new Error("Photo exceeds byte limit");

  const bytes = photo instanceof Blob ? await photo.arrayBuffer() : photo;
  signal.throwIfAborted();

  const size = jpegDimensions(new Uint8Array(bytes));
  const side = stored ? storedSide : inputSide;

  if (
    size === null ||
    size.width > side ||
    size.height > side ||
    size.width * size.height > inputPixels
  )
    throw new Error("Unsupported photo dimensions");

  const image = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));

  if (
    signal.aborted ||
    !(
      (image.width === size.width && image.height === size.height) ||
      (image.width === size.height && image.height === size.width)
    )
  ) {
    image.close();
    throw new Error("Invalid photo");
  }

  return image;
}

/** Encode serially so a detailed image can use less quality or a smaller canvas. */
export async function encodePhoto(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  signal: AbortSignal,
) {
  for (const [side, quality] of encodes) {
    signal.throwIfAborted();
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    context.drawImage(image, 0, 0, width, height);

    const photo = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );

    signal.throwIfAborted();

    if (photo === null || photo.type !== "image/jpeg" || photo.size === 0) {
      throw new Error("Could not prepare photo");
    }

    if (photo.size <= storedBytes) return photo.arrayBuffer();
  }

  throw new Error("Could not prepare photo within the storage limit");
}

/** Keep the whole selection in memory until review. Never expose file names or paths. */
export async function preparePhotos(
  document: Document,
  files: readonly File[],
  signal: AbortSignal,
  progress: (count: number) => void,
) {
  if (files.length === 0 || files.length > photoLimit) throw new Error("Unsupported photo count");

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });

  if (context === null) throw new Error("Canvas unavailable");

  try {
    const photos: ArrayBuffer[] = [];
    const previews: HTMLCanvasElement[] = [];
    let total = 0;

    for (const file of files) {
      const image = await decodePhoto(file, signal, false);

      try {
        const photo = await encodePhoto(canvas, context, image, signal);
        total += photo.byteLength;

        if (total > albumBytes) throw new Error("Album exceeds storage limit");
        signal.throwIfAborted();
        photos.push(photo);

        const preview = document.createElement("canvas");
        const scale = 128 / Math.max(canvas.width, canvas.height);
        preview.width = Math.max(1, Math.round(canvas.width * scale));
        preview.height = Math.max(1, Math.round(canvas.height * scale));
        const paint = preview.getContext("2d");

        if (!paint) throw new Error("Canvas unavailable");
        paint.drawImage(canvas, 0, 0, preview.width, preview.height);
        preview.setAttribute("role", "img");
        preview.setAttribute("aria-label", "Selected photo " + photos.length);
        previews.push(preview);
        progress(photos.length);
      } finally {
        image.close();
      }
    }

    return { photos, previews };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
