import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "CarouselRotation";

const repository = resolve(import.meta.dirname, "../../..");

const directory = resolve(repository, ".agents/skills/verify-carousel-rotation");

export function rotationSpec(consumer: "Accept" | "Refuse" | "Lag") {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${consumer}.cfg`), "utf8"),
  };
}

export const coveredFiles = [
  "packages/components/src/carousel-state.ts",
  "packages/components/src/track-carousel.ts",
  "packages/components/src/carousel.ts",
] as const;

export function coverageFingerprint(
  files: ReadonlyArray<readonly [path: string, contents: string]> = coveredFiles.map((path) => [
    path,
    readFileSync(resolve(repository, path), "utf8"),
  ]),
) {
  const normalized = files.map(([path, contents]) => [path, contents.replaceAll("\r\n", "\n")]);
  const digest = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");

  return `sha256:${digest}`;
}

export function recordedFingerprints() {
  const skill = readFileSync(resolve(directory, "SKILL.md"), "utf8");

  return Array.from(
    skill.matchAll(/^\*\*Covered fingerprint:\*\* `(sha256:[0-9a-f]{64})`$/gm),
    (match) => match[1],
  );
}
