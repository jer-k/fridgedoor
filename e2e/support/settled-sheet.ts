import { expect, type Locator } from "@playwright/test";

/**
 * Wait until a `Sheet` that has just opened stops moving. Its buttons slide in with it, so a tap
 * during the slide can land on the button beside the one a test looked up, and a measurement
 * is of a sheet still on its way. Call this before the first tap, check of a position or
 * measurement in the sheet. Filling a text box or pressing a key doesn't need it.
 *
 * The app starts the slide on an animation frame, so a test that pauses the page's clock has to
 * run the clock first.
 */
export async function settledSheet(sheet: Locator) {
  await expect(sheet).toBeVisible();
  await expect
    .poll(
      () =>
        sheet.evaluate(
          (popup) =>
            !popup.hasAttribute("data-starting-style") &&
            popup.getAnimations().every(({ playState }) => playState === "finished"),
        ),
      { message: "the sheet has stopped moving" },
    )
    .toBe(true);
}
