export const wallIdleMinutes = 2;

export const wallIdleStorageKey = "fridgedoor.wall-idle-return";

export function readWallIdleReturn(): boolean | null {
  try {
    return window.localStorage.getItem(wallIdleStorageKey) === "true";
  } catch {
    return null;
  }
}

export function saveWallIdleReturn(enabled: boolean): boolean {
  try {
    window.localStorage.setItem(wallIdleStorageKey, String(enabled));

    return true;
  } catch {
    return false;
  }
}
