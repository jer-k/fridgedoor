import { execFileSync } from "node:child_process";
import { it } from "vitest";

it("rejects spacing violations and keeps repeated CLI fixes stable", () => {
  execFileSync(process.execPath, [
    "tools/oxlint/anti-slop/rules/require-readable-spacing-cli.test.ts",
  ]);
});
