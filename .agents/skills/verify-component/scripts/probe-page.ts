import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Page } from "@playwright/test";
import { Schema } from "effect";
import { caseSegments, errorMessage, outputPath, readJson, root, writeJson } from "./common.ts";
import { targets } from "./probe-targets.ts";

export interface Check {
  rule: string;
  status: "PASS" | "FAIL" | "WARN";
  expected: string;
  found: string;
  evidence: string;
}

const allowlist = Schema.Array(
  Schema.Struct({
    rule: Schema.NonEmptyString,
    target: Schema.NonEmptyArray(
      Schema.Union([Schema.NonEmptyString, Schema.NonEmptyArray(Schema.NonEmptyString)]),
    ),
    reason: Schema.NonEmptyString,
  }),
);

const pageOnlyRules = ["html-has-lang", "landmark-one-main", "page-has-heading-one"];

function acceptedFindings(caseId: string) {
  const segments = caseSegments(caseId);

  const path =
    join(root, ".agents/skills/verify-component/features/allowlists", ...segments) + ".a11y.json";

  const accepted = readJson<unknown>(path) ?? [];

  try {
    return Schema.decodeUnknownSync(allowlist)(accepted);
  } catch (error) {
    throw new Error(`Invalid axe allowlist ${path}: ${errorMessage(error)}`);
  }
}

async function a11y(page: Page, runDir: string, caseId: string): Promise<Check[]> {
  const { AxeBuilder } = await import("@axe-core/playwright");
  const evidence = outputPath("axe.json", runDir);

  const results = await new AxeBuilder({ page })
    .include("body")
    .exclude("#root:not([data-workbench-ready]) > main")
    .exclude("iframe[data-effect-ui-devtools]")
    .exclude("[data-effect-ui-devtools-highlight]")
    .disableRules(pageOnlyRules)
    .analyze();

  writeJson(evidence, results);
  const accepted = acceptedFindings(caseId);
  const failures: Check[] = [];
  const acceptedChecks: Check[] = [];

  for (const violation of results.violations) {
    for (const node of violation.nodes) {
      const waiver = accepted.find(
        ({ rule, target }) => rule === violation.id && isDeepStrictEqual(target, node.target),
      );

      const check: Check = {
        rule: violation.id,
        status: waiver ? "WARN" : "FAIL",
        expected: "no unaccepted axe violations",
        found: `${node.impact ?? violation.impact ?? "unknown impact"} at ${JSON.stringify(node.target)}${waiver ? ` (accepted: ${waiver.reason})` : ""}`,
        evidence,
      };

      (waiver ? acceptedChecks : failures).push(check);
    }
  }

  if (failures.length) return [...failures, ...acceptedChecks];

  return [
    {
      rule: "axe-violations",
      status: "PASS",
      expected: "0 unaccepted axe violations",
      found: "0",
      evidence,
    },
    ...acceptedChecks,
  ];
}

/** Run probes that need direct access to the existing Playwright page. */
export async function inspectPage(page: Page, runDir: string, caseId: string, args: string[]) {
  if (args.length === 1 && args[0] === "a11y") return a11y(page, runDir, caseId);

  if (args.length === 1 && args[0] === "targets") return targets(page, runDir, caseId);

  if (args.length === 1 && args[0] === "viewport") {
    return page.evaluate(() => {
      const root = document.querySelector("#root[data-workbench-ready]");

      if (!root) throw new Error("The workbench case root is missing");

      return {
        document: {
          scrollWidth:
            document.scrollingElement?.scrollWidth ?? document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        },
        caseRoot: { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth },
      };
    });
  }

  throw new Error("Expected inspect-probe a11y, targets or viewport");
}
