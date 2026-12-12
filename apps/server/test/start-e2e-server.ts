import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pgUrl = process.env["TEST_DATABASE_URL"];

process.env["NODE_ENV"] = "test";

if (pgUrl === undefined) {
  const directory = mkdtempSync(join(tmpdir(), "fridgedoor-e2e-"));
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  process.env["DATABASE_URL"] = join(directory, "fridgedoor.db");
} else {
  process.env["DATABASE_URL"] = pgUrl;
}

await import("../src/node/main.ts");
