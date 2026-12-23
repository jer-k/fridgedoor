import { Schema } from "effect";
import { Build, Job } from "./config.ts";

export const hardTimeout = 25_000;

export const Check = Schema.Literals([
  "build",
  "identity",
  "first-refresh",
  "first-occurrence",
  "second-identity",
  "second-refresh",
  "stability",
  "agenda",
]);

export const Stage = Schema.Literals([
  "invocation",
  "configuration",
  "lock",
  ...Check.literals,
  "deadline",
  "cleanup",
  "finished",
]);

export type Check = typeof Check.Type;

export type Stage = typeof Stage.Type;

export const Report = Schema.Struct({
  job: Schema.NullOr(Job),
  build: Schema.NullOr(Build),
  status: Schema.Literals(["passed", "failed"]),
  stage: Stage,
  checks: Schema.Array(Check).check(Schema.isMaxLength(Check.literals.length)),
  elapsedMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(30_000)),
  cleanup: Schema.Literals(["not-needed", "complete", "unconfirmed"]),
});

export type Report = typeof Report.Type;

export const readReport = Schema.decodeUnknownSync(Report, { onExcessProperty: "error" });

export function failedReport(job: typeof Job.Type | null, stage: Stage, elapsedMs: number): Report {
  return {
    job,
    build: null,
    status: "failed",
    stage,
    checks: [],
    elapsedMs: Math.min(30_000, Math.round(elapsedMs)),
    cleanup: stage === "deadline" || stage === "cleanup" ? "unconfirmed" : "not-needed",
  };
}
