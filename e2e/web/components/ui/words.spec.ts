import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { workbenchURL } from "../../../../playwright.config.ts";

const settings = [
  { name: "320px", large: false },
  { name: "320px, 200% text", large: true },
];

/** Places where the words must stay whole. */
const rows = ["firstText", "lastText", "firstStack", "lastStack"];

/** Every place a very long word must break inside. */
const places = {
  "a stack or row": ["alone", ...rows],
  "a field, grid or card": ["firstField", "gridCell", "cardText", "cardHeading"],
  "a dialog or page": [
    "dialogText",
    "dialogHeading",
    "pageRow",
    "pageColumn",
    "wrappedRow",
    "wrappedGrid",
  ],
};

/** The narrowest cards in the app with something beside their text. */
const boards = [
  { name: "a 250px card", screen: 320, wall: false },
  { name: "a 336px card on a 1280px wall", screen: 1280, wall: true },
];

async function open(page: Page, name: string, large: boolean, width = 320) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${workbenchURL}WordsExample/${name}?bare`);
  await expect(
    page
      .locator(
        ".fd-piece-example p, .fd-piece-example h3, [role=dialog] p, [role=dialog] h3, .fd-piece-example label",
      )
      .first(),
  ).toBeAttached({
    timeout: 20_000,
  });
  await page.evaluate((large) => {
    if (large) document.documentElement.style.fontSize = "200%";

    return document.fonts.ready;
  }, large);
}

/** The words drawn across more than one line. */
const splitWords = (page: Page) =>
  page.locator(".fd-piece-example p").evaluateAll((paragraphs) =>
    paragraphs.flatMap((paragraph) => {
      const text = paragraph.firstChild;

      if (text === null) return [];

      return [...(text.textContent ?? "").matchAll(/\S+/gu)].flatMap((word) => {
        const range = document.createRange();

        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);

        return range.getClientRects().length > 1 ? [word[0]] : [];
      });
    }),
  );

/** How far words or boxes reach past the screen or spill out of their own box. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;

    return Math.max(
      0,
      ...[...document.querySelectorAll(".fd-piece-example *, [role=dialog] *")].flatMap((node) => {
        const box = node.getBoundingClientRect();

        if (box.width <= 1 || node.matches("input")) return [];

        const spilled = node.clientWidth > 0 ? node.scrollWidth - node.clientWidth : 0;

        return [box.right - width, -box.left, spilled];
      }),
    );
  });

for (const setting of settings) {
  test(`a growing child keeps ordinary words whole at ${setting.name}`, async ({ page }) => {
    for (const name of rows) {
      await open(page, name, setting.large);
      await expect.soft.poll(() => splitWords(page), name).toEqual([]);
      await expect.soft.poll(() => overflow(page), name).toBeLessThan(1);
    }
  });

  for (const [place, names] of Object.entries(places)) {
    test(`a very long word breaks inside ${place} at ${setting.name}`, async ({ page }) => {
      for (const name of names) {
        await open(page, `${name}Long`, setting.large);
        await expect.soft.poll(() => overflow(page), name).toBeLessThan(1);
      }
    });
  }
}

for (const board of boards) {
  test(`text stays beside an avatar and a checkbox in ${board.name}`, async ({ page }) => {
    for (const name of ["boardAvatar", "boardCheckbox"]) {
      await open(page, name, false, board.screen);

      if (board.wall) {
        await page.evaluate(() => {
          document.documentElement.dataset["density"] = "wall";
        });
      }

      const row = page.locator(".fd-piece-board-card .fd-piece");

      await expect.soft
        .poll(
          () =>
            row.first().evaluate((card) => {
              const paragraph = card.querySelector("p");
              const lead = paragraph?.previousElementSibling;

              if (!paragraph || !lead) return false;

              return paragraph.getBoundingClientRect().top < lead.getBoundingClientRect().bottom;
            }),
          name,
        )
        .toBe(true);
      await expect.soft.poll(() => splitWords(page), name).toEqual([]);
    }
  });
}
