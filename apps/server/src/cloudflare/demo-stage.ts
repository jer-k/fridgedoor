/** Resolve the demo default for the deployment stage and its database. */
export function demoDataForStage(
  stage: string,
  store: "do-sqlite" | "hyperdrive",
  requested: "true" | "false" | undefined,
) {
  if (stage === "prod" && requested === "true") {
    return { error: "FRIDGEDOOR_DEMO_DATA=true is forbidden on the prod stage." };
  }

  return {
    enabled:
      stage !== "prod" &&
      stage !== "e2e" &&
      (requested === "true" || (requested === undefined && store === "do-sqlite")),
  };
}
