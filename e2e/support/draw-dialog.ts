import type { Locator } from "@playwright/test";

/** Waits until an opening dialog has finished moving and its last frame is on screen. */
export const drawDialog = (dialog: Locator) =>
  dialog.evaluate(async (popup) => {
    const frame = () => new Promise(requestAnimationFrame);

    await frame();
    await frame();
    await Promise.allSettled(popup.getAnimations().map(({ finished }) => finished));
    await frame();
    await frame();
  });
