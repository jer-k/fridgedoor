import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("aligns event titles and reflows the timetable at 200% text on a narrow phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(`${workbenchURL}AppAgendaExample/today?bare`);

  const agenda = page.getByRole("region", { name: "Agenda" });

  const workshop = agenda.getByRole("button", {
    name: /Pottery workshop, Community arts center, Avery Lane, Now/,
  });

  const sale = agenda.getByRole("button", { name: "All day, Library book sale, Library" });
  const workshopTitle = workshop.getByText("Pottery workshop", { exact: true });
  const saleTitle = sale.getByText("Library book sale", { exact: true });
  const start = workshop.getByText("9:30 AM", { exact: true });
  const end = workshop.getByText("11:00 AM", { exact: true });

  await expect(workshop).toBeVisible();
  await expect(sale).toBeVisible();

  for (const size of [100, 200]) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;

      return document.fonts.ready;
    }, size);

    expect(
      await agenda.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    expect((await workshop.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect((await sale.boundingBox())?.height).toBeGreaterThanOrEqual(44);

    for (const clock of [start, end]) {
      const lines = await clock.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);

        return range.getClientRects().length;
      });

      expect(lines).toBe(1);
    }

    if (size === 100) {
      expect((await workshopTitle.boundingBox())?.x).toBe((await saleTitle.boundingBox())?.x);
    } else {
      const titleBox = await workshopTitle.boundingBox();
      const startBox = await start.boundingBox();
      const endBox = await end.boundingBox();

      if (!titleBox || !startBox || !endBox) throw new Error("Missing workshop title or time");
      expect(titleBox.x).toBeCloseTo(startBox.x, 0);
      expect(titleBox.y).toBeGreaterThanOrEqual(
        Math.max(startBox.y + startBox.height, endBox.y + endBox.height),
      );

      const { widthDifference, wordLines } = await workshopTitle.evaluate((element) => {
        const title = element.closest('[data-part="event-title"]');
        const button = element.closest("button");
        const text = element.firstChild;
        const word = "workshop";
        const offset = text?.textContent?.indexOf(word) ?? -1;

        if (!title || !button || !text || offset < 0) throw new Error("Missing workshop layout");

        const style = getComputedStyle(button);

        const contentWidth =
          button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

        const range = document.createRange();

        range.setStart(text, offset);
        range.setEnd(text, offset + word.length);

        return {
          widthDifference: Math.abs(contentWidth - title.getBoundingClientRect().width),
          wordLines: range.getClientRects().length,
        };
      });

      expect(widthDifference).toBeLessThanOrEqual(1);
      expect(wordLines).toBe(1);

      await sale.tap();
      await expect(sale).toHaveAttribute("aria-pressed", "true");
      await expect(workshop).toHaveAttribute("aria-pressed", "false");
    }

    await workshop.tap();
    await expect(workshop).toHaveAttribute("aria-pressed", "true");
  }
});

test("gives event locations a full line at narrow wall sizing", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(`${workbenchURL}AppAgendaExample/wall?bare`);

  const workshop = page.getByRole("button", {
    name: /Pottery workshop, Community arts center, Avery Lane, Now/u,
  });

  const location = workshop.getByText("Community arts center", { exact: true });

  await expect(location).toBeVisible();
  await expect(workshop.getByText("·", { exact: true })).toBeHidden();

  const [locationBox, ownerBox, timeBox] = await Promise.all([
    location.boundingBox(),
    workshop.getByText("Avery Lane", { exact: true }).boundingBox(),
    workshop.getByText("9:30 AM", { exact: true }).boundingBox(),
  ]);

  expect(locationBox!.x).toBe(timeBox!.x);
  expect(locationBox!.y).toBeGreaterThanOrEqual(ownerBox!.y + ownerBox!.height);
});

test("roves across wall Agenda days and activates a continuation with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${workbenchURL}AppAgendaExample/wall?bare`);

  const agenda = page.getByRole("region", { name: "Agenda" });

  const sunday = agenda.getByRole("button", {
    name: "Sunday, October 18, 2026, Today",
    exact: true,
  });

  const monday = agenda.getByRole("button", { name: "Monday, October 19, 2026" });
  const firstTrain = agenda.getByRole("button", { name: /^10:30 PM.*Overnight train/u });
  const secondTrain = agenda.getByRole("button", { name: /^Continues.*Overnight train/u });

  await expect(agenda).toHaveCSS("font-size", "22px");
  await expect(sunday).toHaveAttribute("aria-current", "date");
  await expect(sunday.getByText("Today", { exact: true })).toBeVisible();

  const [buttonBox, dateBox] = await Promise.all([
    sunday.boundingBox(),
    sunday.getByText("Sunday, October 18, 2026", { exact: true }).boundingBox(),
  ]);

  expect(
    Math.abs(dateBox!.y + dateBox!.height / 2 - (buttonBox!.y + buttonBox!.height / 2)),
  ).toBeLessThan(1);
  expect(buttonBox?.height).toBeGreaterThanOrEqual(56);
  expect((await secondTrain.boundingBox())?.height).toBeGreaterThanOrEqual(56);
  await expect(firstTrain.getByText("10:30 PM", { exact: true })).toBeVisible();
  await expect(secondTrain.getByText("7:15 AM", { exact: true })).toBeVisible();

  await sunday.focus();
  await page.keyboard.press("ArrowRight");
  await expect(monday).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(monday).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("ArrowDown");
  await expect(agenda.getByRole("button", { name: /Family visiting/ }).last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(secondTrain).toBeFocused();
  await page.keyboard.press("Space");
  await expect(secondTrain).toHaveAttribute("aria-pressed", "true");
  await expect(firstTrain).toHaveAttribute("aria-pressed", "false");
  await expect(monday).toHaveAttribute("aria-pressed", "false");
});
