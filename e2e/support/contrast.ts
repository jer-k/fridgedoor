import type { Locator } from "@playwright/test";

/** Measure rendered foreground and background colours on an opaque element. */
export async function contrast(target: Locator) {
  return target.evaluate((element) => {
    const styles = getComputedStyle(element);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");

    if (context === null)
      throw new Error("A canvas is needed to read the foreground and background colours.");

    function linear(channel: number) {
      const srgb = channel / 255;

      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    }

    const luminance = (colour: string) => {
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;

      return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    };

    const ink = luminance(styles.color);
    const background = luminance(styles.backgroundColor);

    return {
      ratio: (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05),
      lightInk: ink > background,
    };
  });
}
