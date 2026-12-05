const baseWorker = "fridgedoor";

const workersDev = { enabled: true, previewsEnabled: false };

/** Select the local Worker, deployed parent, or named Preview for a stack stage. */
export function appStage(stage: string, dev: boolean) {
  if (dev) {
    const localStage = stage.toLowerCase().replaceAll("_", "-");
    const name = `${baseWorker}-${localStage}`;

    if (name.length <= 63 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(localStage)) {
      return { name, workersDev };
    }

    return undefined;
  }

  if (stage === "main") {
    return { name: baseWorker, workersDev };
  }

  if (stage.length <= 63 - baseWorker.length - 1 && /^[a-z]([a-z0-9-]*[a-z0-9])?$/.test(stage)) {
    return { preview: { of: baseWorker, name: stage } };
  }

  return undefined;
}
