import sharp from "sharp";

/** A large noisy landscape sensor frame with an EXIF rotation. The left red half should become the top half. */
export async function syntheticCameraPhoto() {
  const width = 4032;
  const height = 3024;
  const bytes = Buffer.alloc(width * height * 3);
  let seed = 271;

  for (let index = 0; index < bytes.length; index += 3) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const red = (index / 3) % width < width / 2;
    const noise = seed >>> 25;
    bytes[index] = noise + (red ? 125 : 0);
    bytes[index + 1] = noise;
    bytes[index + 2] = noise + (red ? 0 : 125);
  }

  return sharp(bytes, { raw: { width, height, channels: 3 } })
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 90 })
    .toBuffer();
}

export const syntheticSlide = () =>
  sharp({ create: { width: 384, height: 256, channels: 3, background: "#169f8e" } })
    .jpeg()
    .toBuffer();
