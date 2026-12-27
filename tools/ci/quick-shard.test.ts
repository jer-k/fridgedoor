import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { JSONReport } from "@playwright/test/reporter";

test("shards keep all projects for a file together and run an unmeasured spec", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "fridgedoor-quick-shard-test-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const require = createRequire(import.meta.url);
  const playwright = JSON.stringify(require.resolve("@playwright/test"));

  writeFileSync(
    join(directory, "playwright.config.cjs"),
    `module.exports = {
      projects: [
        { name: "chromium / phone", dependencies: ["setup"] },
        { name: "chromium / wall", dependencies: ["setup"] },
        { name: "setup", testMatch: "warm-up.setup.cjs" },
      ],
    };`,
  );

  for (const [file, title] of [
    ["new[phone].spec.cjs", "new spec"],
    ["newp.spec.cjs", "another spec"],
  ] as const) {
    writeFileSync(
      join(directory, file),
      `const { test } = require(${playwright});
      test(${JSON.stringify(title)}, () => {});`,
    );
  }

  writeFileSync(
    join(directory, "warm-up.setup.cjs"),
    `const { test } = require(${playwright});
    test("warm up", () => {
      if (process.env["FAIL_WARM_UP"]) throw new Error("warm-up fixture failed");
    });`,
  );

  const program = fileURLToPath(new URL("./quick-shard.ts", import.meta.url));

  function runShard(shard: string, { list = false, failWarmUp = false } = {}) {
    return spawnSync(process.execPath, [program, "chromium", shard, ...(list ? ["--list"] : [])], {
      cwd: directory,
      encoding: "utf8",
      env: {
        ...process.env,
        E2E_MATRIX: "quick",
        E2E_SUITE: "components",
        FAIL_WARM_UP: failWarmUp ? "1" : "",
      },
    });
  }

  for (const [shard, file, title] of [
    ["1/2", "new[phone].spec.cjs", "new spec"],
    ["2/2", "newp.spec.cjs", "another spec"],
  ] as const) {
    const result = runShard(shard, { list: true });

    assert.equal(result.status, 0, result.stdout + result.stderr);

    const report: JSONReport = JSON.parse(result.stdout);

    const cases = report.suites.flatMap((suite) =>
      suite.specs.flatMap((spec) =>
        spec.tests.map((entry) => [entry.projectName, spec.file, spec.title]),
      ),
    );

    assert.deepEqual(cases.toSorted(), [
      ["chromium / phone", file, title],
      ["chromium / wall", file, title],
      ["setup", "warm-up.setup.cjs", "warm up"],
    ]);
  }

  const empty = runShard("1/3", { list: true });

  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /Cannot divide 2 discovered files into 3 nonempty shards/);

  const failure = runShard("1/2", { failWarmUp: true });

  assert.equal(failure.status, 1, failure.stdout + failure.stderr);
  assert.match(failure.stdout, /warm-up fixture failed/);
  assert.match(failure.stdout, /2 did not run/);
});
