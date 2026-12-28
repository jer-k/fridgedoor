import { expect, test, type Page } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";
import { setReducedMotion } from "../support/browser-interactions.ts";

async function openMarquee(page: Page, variant = "notices") {
  await page.goto(`${workbenchURL}MarqueeExample/${variant}?bare`);

  return {
    viewport: page.getByRole("region", { name: "Community notices" }),
    pause: page.getByRole("button", { name: "Pause scrolling" }),
    resume: page.getByRole("button", { name: "Resume scrolling" }),
  };
}

test("overflows, pauses via keyboard and resumes via touch", async ({ page }) => {
  await setReducedMotion(page, "no-preference");
  const { viewport, pause, resume } = await openMarquee(page);
  const offset = () => viewport.evaluate((element) => element.scrollLeft);
  await expect(pause).toBeEnabled();
  await expect.poll(offset).toBeGreaterThan(0);

  await pause.press("Space");
  await expect(resume).toBeFocused();
  const held = await offset();
  await resume.tap();
  await expect(pause).toBeEnabled();
  await expect.poll(offset).not.toBe(held);

  await viewport.tap();
  await expect(resume).toBeEnabled();
});

test("fitting content starts static and resizing can enable playback", async ({ page }) => {
  await setReducedMotion(page, "no-preference");
  const { viewport, pause } = await openMarquee(page, "fitting");
  await expect(pause).toBeDisabled();
  await expect(viewport).not.toHaveAttribute("tabindex");
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBe(0);

  await viewport.evaluate((element) => element.style.setProperty("inline-size", "100px"));
  await expect(pause).toBeEnabled();
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
});

test("reduced motion leaves the only copy of the last notice reachable by keyboard", async ({
  page,
}) => {
  await setReducedMotion(page, "reduce");
  const { viewport, pause } = await openMarquee(page);
  await expect(pause).toBeDisabled();
  await expect(viewport).toHaveAttribute("tabindex", "0");
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBe(0);

  const last = viewport.getByText("Bike workshop", { exact: true });
  await expect(last).toHaveCount(1);
  await expect(last).not.toBeInViewport();
  await expect
    .poll(
      async () => {
        await viewport.press("ArrowRight", { delay: 150 });

        return viewport.evaluate(
          (element) => element.scrollWidth - element.clientWidth - element.scrollLeft,
        );
      },
      { intervals: [100] },
    )
    .toBeLessThan(20);
  await expect(last).toBeInViewport({ ratio: 0.8 });
});
