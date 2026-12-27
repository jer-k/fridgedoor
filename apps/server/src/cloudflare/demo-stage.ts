/** Resolve the demo default for the deployment stage and its database. */
export function demoDataForStage(
  stage: string,
  store: "do-sqlite" | "hyperdrive",
  requested: "true" | "false" | undefined,
) {
  return (
    stage !== "e2e" && (requested === "true" || (requested === undefined && store === "do-sqlite"))
  );
}

/** The public main demo can predate calendar seeding. PR demos seed only on first use. */
export function previewCalendarForStage(stage: string, dev: boolean, demo: boolean) {
  if (dev || !demo) return "false";

  if (stage === "main") return "backfill";

  return /^pr-[1-9][0-9]*$/u.test(stage) ? "true" : "false";
}
