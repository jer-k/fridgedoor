import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("finishes, undoes and skips tasks, switches views and receives live changes", async ({
  page,
  request,
}, testInfo) => {
  const id = randomUUID();
  const title = `Brush teeth ${id.slice(0, 8)}`;
  const member = `Ada ${id.slice(0, 8)}`;
  const memberId = `member-${id}`;

  const task = {
    id: `task-${id}`,
    title,
    icon: "🪥",
    assignees: [memberId],
    completion: "any",
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
    schedule: { _tag: "Once" },
    partsOfDay: ["morning"],
    position: 0,
  };

  expect(
    (
      await request.post("/api/members", {
        data: { id: memberId, name: member, colour: "#33875e" },
      })
    ).ok(),
  ).toBe(true);
  expect((await request.post("/api/tasks", { data: task })).ok()).toBe(true);
  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";

  await page.goto(`/tasks?view=by-person${density}`);

  const toggle = page.getByRole("button", {
    name: `Mark ${title} done for ${member}`,
    exact: true,
  });

  const undo = page.getByRole("button", { name: `Undo ${title} for ${member}`, exact: true });
  await expect(toggle).toBeVisible();
  await toggle.tap();
  await expect(undo).toHaveAttribute("aria-pressed", "true");
  await expect(undo).toBeEnabled();
  await page.reload();
  await expect(undo).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row.getByText(`Done by ${member}`, { exact: true })).toBeVisible();

  await undo.tap();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: `Actions for ${title} for ${member}` }).tap();
  await page.getByRole("menuitem", { name: "Skip" }).tap();
  await expect(toggle).toBeDisabled();
  await expect(row.getByText("Skipped")).toBeVisible();

  await page.getByRole("tab", { name: "By time of day" }).tap();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "by-time-of-day" &&
      (!density || url.searchParams.get("density") === "wall"),
  );
  await expect(page.getByRole("heading", { name: "Morning", exact: true })).toBeVisible();
  await expect(row.getByText(member, { exact: true })).toBeVisible();

  const liveTitle = `Pack lunch ${id.slice(0, 8)}`;
  expect(
    (
      await request.post("/api/tasks", {
        data: { ...task, title: liveTitle, id: `live-${id}`, partsOfDay: ["afternoon"] },
      })
    ).ok(),
  ).toBe(true);
  await expect(page.getByText(liveTitle, { exact: true })).toBeVisible();
});

test("refetches tasks created while the SSE connection was down", async ({ page, request }) => {
  let attempts = 0;
  const reconnect = Promise.withResolvers<void>();

  await page.route("**/api/changes", async (route) => {
    attempts++;

    if (attempts === 1) {
      await route.abort();

      return;
    }

    await reconnect.promise;
    await route.continue();
  });

  try {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Up for Grabs" })).toBeVisible();

    const id = randomUUID();
    const title = `Offline chore ${id.slice(0, 8)}`;

    await expect.poll(() => attempts).toBeGreaterThanOrEqual(2);
    expect(
      (
        await request.post("/api/tasks", {
          data: {
            id,
            title,
            assignees: [],
            completion: "any",
            // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
            schedule: { _tag: "Once" },
            partsOfDay: [],
            position: 0,
          },
        })
      ).ok(),
    ).toBe(true);
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    reconnect.resolve();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  } finally {
    reconnect.resolve();
  }
});
