import { expect, type Locator } from "@playwright/test";

/**
 * Pick a zone from the household time zone list, which is closed again on return.
 *
 * The option is brought into view before the press. Scrolling to it can move the page too, and
 * the list then changes height as it follows its box. A press that did its own scrolling could
 * land on a neighboring zone, because it waits for the option to be still only before it scrolls.
 * With a paused clock, advance the closing frames so the popup can unmount.
 */
export async function pickTimeZone(zone: Locator, label: string, options?: { clockPaused: true }) {
  await zone.click();
  const list = zone.page().getByRole("listbox", { name: "Time zone" });
  const option = list.getByRole("option", { name: label, exact: true });
  await option.scrollIntoViewIfNeeded();
  await option.click();

  if (options?.clockPaused) await zone.page().clock.runFor(500);

  await expect(list).toBeHidden();
}
