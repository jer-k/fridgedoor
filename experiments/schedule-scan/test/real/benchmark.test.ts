import { expect, it } from "vitest";
import { loadCases, report } from "./benchmark.ts";
import { parseTranscript } from "./ocr.ts";

it("keeps distinct public pages and valid labels in fixed splits", async () => {
  const dev = await loadCases("dev");
  const test = await loadCases("test");
  const all = [...dev, ...test];
  expect(dev).toHaveLength(10);
  expect(test).toHaveLength(40);
  expect(dev.map((page) => page.id)).toContain("alameda");
  expect(dev.every((page) => page.split === "dev")).toBe(true);
  expect(test.every((page) => page.split === "test")).toBe(true);
  expect(new Set(dev.map((page) => page.category))).toEqual(
    new Set(test.map((page) => page.category)),
  );

  for (const key of ["id", "sha256", "url"] as const) {
    expect(new Set(all.map((page) => page[key])).size).toBe(all.length);
  }

  for (const page of all) {
    expect(page.id).toMatch(/^[a-z0-9-]+$/);
    expect(page.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(new URL(page.url).protocol).toBe("https:");
    expect(page.page).toBeGreaterThan(0);
    expect(page.scope).toBeTruthy();
    expect(page.rows.length).toBeGreaterThan(0);

    for (const row of page.rows) {
      expect(new Date(row.date).toISOString().slice(0, 10)).toBe(row.date);
      expect(row.title.trim()).toBeTruthy();
    }
  }
});

it("round-trips all reference labels and rejects incomplete submissions", async () => {
  for (const split of ["dev", "test"] as const) {
    const pages = await loadCases(split);
    const labels = Object.fromEntries(pages.map((page) => [page.id, page.rows]));
    const result = report(pages, JSON.stringify(labels));
    expect(result.summary).toMatchObject({
      hits: split === "dev" ? 125 : 593,
      missed: 0,
      extra: 0,
      exact: pages.length,
    });
    expect(() => report(pages, "{}")).toThrow("case ID");
  }
});

it("diagnoses correct fields paired with the wrong row and penalizes duplicates", async () => {
  const pages = (await loadCases("dev")).slice(0, 1);
  const page = pages[0];

  if (!page) throw new Error("Missing example");

  const rows = [
    { date: "2026-01-01", title: "A" },
    { date: "2026-01-02", title: "B" },
  ];

  const predictions = [
    { date: "2026-01-01", title: "B" },
    { date: "2026-01-02", title: "A" },
    { date: "2026-01-02", title: " a " },
    { date: "2026-02-29", title: "C" },
  ];

  expect(
    report([{ ...page, rows }], JSON.stringify({ [page.id]: predictions })).summary,
  ).toMatchObject({
    hits: 0,
    missed: 2,
    extra: 4,
    duplicates: 1,
    invalidDates: 1,
    dateHits: 2,
    titleHits: 2,
  });
});

it("checks weekdays and dates and refuses to guess between years or multiple dates", () => {
  expect(
    parseTranscript(
      "Calendar 2026\nFair Thursday, January 1, 2026\nJan 3 Trip 6:30 pm\n04/10 Camp\nMon, Jan 1 Error\nFeb 30 Error\nApril 3 Canceled\nMay 1 A May 2 B",
    ),
  ).toEqual([
    { date: "2026-01-01", title: "Fair" },
    { date: "2026-01-03", title: "Trip" },
    { date: "2026-04-10", title: "Camp" },
  ]);
  expect(parseTranscript("2025-2026\nJan 3 Trip")).toEqual([]);
});
