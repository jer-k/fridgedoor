export const wallIdleMinutes = 2;

export const wallIdleStorageKey = "fridgedoor.wall-idle-return";

export function readLegacyWallIdleReturn(): boolean | null {
  try {
    const stored = window.localStorage.getItem(wallIdleStorageKey);

    if (stored === "true") return true;

    if (stored === "false") return false;

    return null;
  } catch {
    return null;
  }
}
