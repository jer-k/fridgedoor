import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { rawControlFiles } from "../../../../oxlint.config.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

const folder = mkdtempSync(join(tmpdir(), "fridgedoor-lint-"));

const config = join(folder, "oxlintrc.json");

writeFileSync(
  config,
  JSON.stringify({
    categories: { correctness: "off" },
    jsPlugins: [{ name: "fridgedoor", specifier: join(root, "tools/oxlint/fridgedoor/index.ts") }],
    rules: { "fridgedoor/no-raw-controls": "error" },
  }),
);

/** Lints only the listed files with the one rule, ignoring the repo's own overrides. */
function lint(files: ReadonlyArray<string>) {
  try {
    return execFileSync(
      join(root, "node_modules/.bin/oxlint"),
      ["--config", config, "--format", "unix", ...files],
      { cwd: root, encoding: "utf8" },
    );
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's output when it exits nonzero.
    return (error as { readonly stdout: string }).stdout;
  }
}

describe("files still allowed to draw raw controls", () => {
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("all exist and still need the exception", () => {
    expect(rawControlFiles.filter((file) => !existsSync(join(root, file)))).toEqual([]);

    const output = lint(rawControlFiles);
    const violating = new Set(output.split("\n").map((line) => line.split(":")[0]));

    expect(rawControlFiles.filter((file) => !violating.has(file))).toEqual([]);
  });
});
