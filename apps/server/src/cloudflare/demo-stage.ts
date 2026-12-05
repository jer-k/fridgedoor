/** Resolve the demo default for the deployment stage, including local workerd. */
export function demoDataForStage(stage: string, requested: "true" | "false" | undefined) {
  if (stage === "prod" && requested === "true") {
    return { error: "FRIDGEDOOR_DEMO_DATA=true is forbidden on the prod stage." };
  }

  return { enabled: stage !== "prod" && stage !== "e2e" && requested !== "false" };
}
