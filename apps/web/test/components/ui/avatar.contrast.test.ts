import { describe, expect, it } from "@effect/vitest";
import { readFileSync } from "node:fs";

const orchard = readFileSync(
  new URL("../../../src/components/orchard.css", import.meta.url),
  "utf8",
);

type Rgb = ReadonlyArray<number>;

const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

const luminance = (color: Rgb) =>
  color
    .map((channel) => channel / 255)
    .map((value) => (value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);

const contrast = (first: Rgb, second: Rgb) => {
  const [light, dark] = [luminance(first), luminance(second)].toSorted((a, b) => b - a);

  return (light! + 0.05) / (dark! + 0.05);
};

const pairs = (token: string) =>
  [
    ...orchard.matchAll(
      new RegExp(`--fd-orchard-${token}: light-dark\\((#\\w{6}), (#\\w{6})\\)`, "gu"),
    ),
  ].map(([, light, dark]) => [rgb(light!), rgb(dark!)]);

const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) =>
  [4, 2, 1].map((bit) => ((bits & bit) === 0 ? 0 : 255)),
);

describe("Avatar contrast", () => {
  it("keeps the initials at 4.5:1 or more for any member color, in every palette", () => {
    const surfaces = pairs("surface");
    const inks = pairs("ink");

    expect(surfaces).toHaveLength(4);
    expect(inks).toHaveLength(4);

    const ratios = surfaces.flatMap((surface, palette) =>
      surface.flatMap((base, scheme) =>
        corners.map((color) =>
          contrast(
            inks[palette]![scheme]!,
            base.map((channel, index) => color[index]! * 0.22 + channel * 0.78),
          ),
        ),
      ),
    );

    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
  });
});
