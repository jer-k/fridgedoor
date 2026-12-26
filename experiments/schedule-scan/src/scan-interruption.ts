const key = "schedule-scan:500m";

/** Keep only a stage and counters in this tab. A completed or stopped scan clears them. */
export function rememberStage(stage: string) {
  try {
    if (stage) sessionStorage.setItem(key, stage);
    else sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

export function interruptedStage() {
  try {
    const stage = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);

    return stage ?? "";
  } catch {
    return "";
  }
}
