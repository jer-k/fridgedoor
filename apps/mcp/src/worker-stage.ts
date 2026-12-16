const name = "fridgedoor-mcp";

const workersDev = { enabled: true, previewsEnabled: true };

export function mcpStage(stage: string, dev: boolean) {
  if (dev) {
    const local = stage.toLowerCase().replaceAll("_", "-");
    const worker = `${name}-${local}`;

    return worker.length <= 63 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(local)
      ? { name: worker, workersDev }
      : undefined;
  }

  if (stage === "main") return { name, workersDev };

  return stage.length <= 63 - name.length - 1 && /^pr-[1-9][0-9]*$/.test(stage)
    ? { preview: { of: name, name: stage } }
    : undefined;
}
