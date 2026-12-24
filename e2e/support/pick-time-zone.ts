import { expect, type Locator } from "@playwright/test";

/** Pick a zone from the household time zone list, which is closed again on return. */
export async function pickTimeZone(zone: Locator, label: string) {
  await zone.click();
  const list = zone.page().getByRole("listbox", { name: "Time zone" });
  await list.getByRole("option", { name: label, exact: true }).click();
  await expect(list).toBeHidden();
}
