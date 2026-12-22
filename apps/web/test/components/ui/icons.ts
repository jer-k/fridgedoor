import type { IconGlyph } from "../../../src/components/ui/icon.ts";

const modules = import.meta.glob<Readonly<Record<string, IconGlyph>>>(
  "../../../src/components/ui/icons/*.ts",
  { eager: true },
);

/** Every glyph in the icons folder, named after its file, for showcases and controls. */
export const iconGlyphs: ReadonlyMap<string, IconGlyph> = new Map(
  Object.entries(modules)
    .flatMap(([path, module]) =>
      Object.values(module).map((glyph) => [path.replace(/^.*\/|\.ts$/g, ""), glyph] as const),
    )
    .toSorted(([first], [second]) => first.localeCompare(second)),
);
