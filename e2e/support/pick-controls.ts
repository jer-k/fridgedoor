import { expect, type Locator, type Page } from "@playwright/test";

/** Picks one choice from a library `Select`. */
export async function pickOption(box: Locator, name: string | RegExp) {
  await box.click();
  await box.page().getByRole("option", { name, exact: true }).click();
  await expect(box).toHaveAttribute("aria-expanded", "false");
}

/** Picks a time such as "10:45 AM" in a library `TimeInput`'s popup and closes it. */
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

/** The box of a library `TimeInput`, which shows its time and is named by its label and that time. */
export function timeBox(scope: Page | Locator, label: string | RegExp) {
  return scope.getByRole("button", {
    name: label instanceof RegExp ? label : new RegExp(`^${label} `, "u"),
  });
}
