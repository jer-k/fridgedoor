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
