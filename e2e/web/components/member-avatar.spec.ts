import { expect, test, type Locator } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}MemberAvatarExample/`;

async function contrast(avatar: Locator) {
  return avatar.evaluate((element) => {
    const styles = getComputedStyle(element);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");

    if (context === null) throw new Error("A canvas is needed to read the avatar colours.");

    function linear(channel: number) {
      const srgb = channel / 255;

      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    }

    const luminance = (colour: string) => {
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;

      return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    };

    const ink = luminance(styles.color);
    const background = luminance(styles.backgroundColor);

    return {
      ratio: (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05),
      lightInk: ink > background,
    };
  });
}

test("labels standalone initials and leaves the adjacent name accessible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${exampleURL}standalone?bare`);
  const example = page.getByRole("region", { name: "Member avatar" });
  const avatar = example.getByRole("img", { name: "Celia Vale" });

  await expect(avatar).toHaveText("CV");
  await expect(avatar).toHaveCSS("width", "44px");
  await expect(avatar).toBeInViewport();

  await page.goto(`${exampleURL}with-name?bare`);
  await expect(example.getByRole("img")).toHaveCount(0);
  await expect(example.getByText("نح", { exact: true })).toHaveAttribute("aria-hidden", "true");
  await expect(example.getByText("نور حداد", { exact: true })).toBeVisible();

  await page.goto(`${exampleURL}wall?bare`);
  const wallAvatar = example.getByRole("img", { name: "李明" });

  await expect(wallAvatar).toHaveText("李");
  await expect(wallAvatar).toHaveCSS("width", "56px");
});

test("keeps the initials readable in both colour schemes", async ({ page }) => {
  for (const [colorScheme, caseName] of [
    ["light", "deep-colour"],
    ["dark", "pale-colour"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`${exampleURL}${caseName}?bare`);
    const avatar = page.getByRole("img", { name: "Celia Vale" });

    await expect(avatar).toBeVisible();
    const { ratio, lightInk } = await contrast(avatar);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(lightInk).toBe(colorScheme === "dark");
  }
});

test("a root theme selection overrides the system and restores it when cleared", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${exampleURL}standalone?bare`);
  const avatar = page.getByRole("img", { name: "Celia Vale" });
  await expect(avatar).toBeVisible();
  expect((await contrast(avatar)).lightInk).toBe(false);

  await page.locator("html").evaluate((root) => root.setAttribute("data-theme", "dark"));
  await expect(avatar).toHaveCSS("color-scheme", "dark");
  expect((await contrast(avatar)).lightInk).toBe(true);

  await page.locator("html").evaluate((root) => root.removeAttribute("data-theme"));
  expect((await contrast(avatar)).lightInk).toBe(false);
});
