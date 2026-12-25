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

/** Only deployed PR demos get the public, read-only Google snapshot. */
export function previewCalendarForStage(stage: string, dev: boolean, demo: boolean) {
  return demo && !dev && /^pr-[1-9][0-9]*$/u.test(stage);
}
