import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Presses one choice in an open list, bringing it into view first. Playwright's scrolling can move
 * the page behind a dialog too, and the list then follows its box. A press that did its own
 * scrolling could land beside the choice and leave the list open.
 */
export async function pressOption(option: Locator) {
  await option.scrollIntoViewIfNeeded();
  await option.click();
}

export async function pickOption(box: Locator, name: string | RegExp) {
  await box.click();
  await pressOption(box.page().getByRole("option", { name, exact: true }));
  await expect(box).toHaveAttribute("aria-expanded", "false");
}

export async function pickTime(box: Locator, time: string) {
  const [clock = "", period = ""] = time.split(" ");
  const [hour = "", minute = ""] = clock.split(":");
  await box.click();
  const popup = box.page().getByRole("dialog").filter({ hasText: "Done" }).last();

  for (const [column, value] of [
    ["AM or PM", period],
    ["Hour", hour],
    ["Minute", minute],
  ] as const)
    await popup
      .getByRole("radiogroup", { name: column })
      .getByRole("radio", { name: value, exact: true })
      .click();

  await popup.getByRole("button", { name: "Done" }).click();
  await expect(popup).toBeHidden();
}

export function timeBox(scope: Page | Locator, label: string | RegExp) {
  return scope.getByRole("button", {
    name: label instanceof RegExp ? label : new RegExp(`^${label} `, "u"),
  });
}
