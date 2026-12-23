import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

/** Lints only the listed files with the one rule, ignoring the repo's own overrides. */
function lint(rule: string, files: ReadonlyArray<string>) {
  const folder = mkdtempSync(join(tmpdir(), "fridgedoor-lint-"));
  const config = join(folder, "oxlintrc.json");

  writeFileSync(
    config,
    JSON.stringify({
      categories: { correctness: "off" },
      jsPlugins: [
        { name: "fridgedoor", specifier: join(root, "tools/oxlint/fridgedoor/index.ts") },
      ],
      rules: { [rule]: "error" },
    }),
  );

  try {
    return execFileSync(
      join(root, "node_modules/.bin/oxlint"),
      ["--config", config, "--format", "unix", ...files],
      { cwd: root, encoding: "utf8" },
    );
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's output when it exits nonzero.
    return (error as { readonly stdout: string }).stdout;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Checks that each file excused from a rule still exists and still violates it. */
export function expectListedFilesToViolate(rule: string, files: ReadonlyArray<string>) {
  expect(files.filter((file) => !existsSync(join(root, file)))).toEqual([]);

  const output = lint(rule, files);
  const violating = new Set(output.split("\n").map((line) => line.split(":")[0]));

  expect(files.filter((file) => !violating.has(file))).toEqual([]);
}
