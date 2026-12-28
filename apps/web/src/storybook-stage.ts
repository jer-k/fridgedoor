const baseWorker = "fridgedoor-storybook";

export function storybookStage(stage: string) {
  if (stage === "main") {
    return { name: baseWorker, workersDev: { enabled: true, previewsEnabled: true } };
  }

  if (stage.length <= 63 - baseWorker.length - 1 && /^[a-z]([a-z0-9-]*[a-z0-9])?$/.test(stage)) {
    return { preview: { of: baseWorker, name: stage } };
  }

  return undefined;
}
