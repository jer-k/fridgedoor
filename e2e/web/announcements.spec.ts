import { expect } from "@playwright/test";
import { Schema } from "effect";
import { Announcement } from "../../packages/domain/src/announcements.ts";
import { asked } from "../support/discard-question.ts";
import { test } from "../support/isolated-household.ts";

const readAnnouncements = Schema.decodeUnknownSync(Schema.Array(Announcement));

test.use({ timezoneId: "UTC" });

test("posts once after a lost reply, keeps a live edit draft, and confirms removal", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const collection = `${emptyHousehold}/api/announcements`;
  const posts: Array<string | null> = [];
  const text = "\n\nPicnic at noon\n<b>Bring a blanket</b>";
  const edited = "Meet at the picnic tables.";
  await page.route(collection, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();

      return;
    }

    posts.push(route.request().postData());

    if (posts.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.goto(`${emptyHousehold}/today`);
  const card = page.getByRole("region", { name: "Announcements" });
  const post = card.getByRole("button", { name: "Post announcement" });
  await expect(card.getByRole("list")).toHaveCount(0);
  await post.focus();
  await post.press("Enter");
  const composer = page.getByRole("dialog", { name: "Post an announcement" });
  const draft = composer.getByRole("textbox", { name: "Announcement" });
  await expect(draft).toBeFocused();
  await draft.fill(text);
  await composer.getByRole("button", { name: "Post", exact: true }).tap();
  await expect(composer.getByRole("alert")).toContainText("send the same request");
  await expect(draft).toHaveValue(text);
  await composer.getByRole("button", { name: "Retry change" }).tap();

  const list = page.getByRole("dialog", { name: "Announcements", exact: true });
  await expect(list.getByRole("status")).toHaveText("Announcement posted.");
  expect(posts).toHaveLength(2);
  expect(posts[1]).toBe(posts[0]);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("listitem")).toContainText("<b>Bring a blanket</b>");
  const noteActions = list.getByRole("group", { name: "Picnic at noon <b>Bring a blanket</b>" });
  await noteActions.getByRole("button", { name: /^Pin / }).tap();
  await expect(list.getByRole("button", { name: /^Unpin / })).toBeVisible();
  await list.getByRole("button", { name: "Close" }).press("Escape");
  await expect(list).toBeHidden();
  await expect(post).toBeFocused();
  await expect(card.getByText("Pinned", { exact: true })).toBeVisible();
  expect(await card.getByText("Picnic at noon", { exact: false }).textContent()).toBe(
    text.trimStart(),
  );

  await test.step("Pinned announcements must fit and line up with Tonight at 320px with enlarged text", async () => {
    const viewport = page.viewportSize();

    if (!viewport) throw new Error("Expected a viewport");
    await page.setViewportSize({ width: 320, height: 740 });
    const enlarged = await page.addStyleTag({ content: ":root { font-size: 24px !important; }" });
    const heading = card.getByRole("heading", { name: "Announcements" });
    const tonight = page.getByRole("heading", { name: "Tonight", exact: true });

    await expect(tonight).toBeVisible();
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect((await heading.boundingBox())?.x).toBe((await tonight.boundingBox())?.x);
    await enlarged.evaluate((node) => {
      node.parentNode?.removeChild(node);
    });
    await page.setViewportSize(viewport);
  });

  await card.getByRole("button", { name: "View all (1)" }).tap();
  await list.getByRole("button", { name: /^Edit / }).tap();
  const editor = page.getByRole("dialog", { name: "Edit announcement" });
  const editDraft = editor.getByRole("textbox", { name: "Announcement" });
  await expect(editDraft).toBeFocused();
  await expect(editDraft).toHaveValue(text);
  await editDraft.fill(edited);

  const response = await request.get(collection);
  await expect(response).toBeOK();
  const [note] = readAnnouncements(await response.json());

  if (note === undefined) throw new Error("Expected the posted announcement");
  const item = `${collection}/${note.id}`;
  await expect(
    await request.put(item, {
      data: { text: "The picnic moved to the park.", version: note.version },
    }),
  ).toBeOK();

  await expect(editor.getByRole("alert")).toContainText("changed elsewhere");
  await expect(editor.getByText("The picnic moved to the park.")).toBeVisible();
  await expect(editDraft).toHaveValue(edited);
  const save = editor.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: "Keep my draft" }).tap();
  await expect(editDraft).toHaveValue(edited);
  await expect(save).toBeEnabled();
  const edits: Array<string | null> = [];
  await page.route(item, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();

      return;
    }

    edits.push(route.request().postData());

    if (edits.length === 1) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await save.tap();
  await expect(editor.getByRole("alert")).toContainText("send the same request");
  await expect(editDraft).toHaveValue(edited);
  await editor.getByRole("button", { name: "Retry change" }).tap();
  await expect(list.getByText(edited)).toBeVisible();
  expect(edits).toHaveLength(2);
  expect(edits[1]).toBe(edits[0]);
  await list.getByRole("button", { name: /^Unpin / }).tap();
  await expect(list.getByRole("button", { name: /^Pin / })).toBeVisible();

  const remove = list.getByRole("button", { name: /^Remove / });
  const confirmation = page.getByRole("dialog", { name: "Remove announcement?" });
  await remove.tap();
  const cancel = confirmation.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await cancel.tap();
  await expect(list.getByText(edited)).toBeVisible();
  await remove.tap();
  await confirmation.getByRole("button", { name: "Remove announcement", exact: true }).tap();
  await expect(list.getByRole("status")).toHaveText("Announcement removed.");
  await expect(list.getByText("No announcements yet.")).toBeVisible();
  expect(readAnnouncements(await (await request.get(collection)).json())).toEqual([]);
  await list.getByRole("button", { name: "Close" }).tap();
  await expect(list).toBeHidden();
  await expect(card.getByRole("list")).toHaveCount(0);
  await expect(post).toBeFocused();
});

test("adopts remote text in an untouched editor and saves a removed note as a new post", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const collection = `${emptyHousehold}/api/announcements`;
  const id = "library";
  const item = `${collection}/${id}`;

  const response = await request.post(collection, {
    data: { id, text: "Bring the library books." },
  });

  await expect(response).toBeOK();
  const original = Schema.decodeUnknownSync(Announcement)(await response.json());

  await page.goto(`${emptyHousehold}/today`);
  const card = page.getByRole("region", { name: "Announcements" });
  await card.getByRole("button", { name: "View all (1)" }).tap();
  const list = page.getByRole("dialog", { name: "Announcements", exact: true });
  await list.getByRole("button", { name: /^Edit / }).tap();
  const editor = page.getByRole("dialog", { name: "Edit announcement" });
  const draft = editor.getByRole("textbox", { name: "Announcement" });
  const save = editor.getByRole("button", { name: "Save changes" });
  const latestText = "Return the library books on Saturday.";

  const updated = await request.put(item, {
    data: { text: latestText, version: original.version },
  });

  await expect(updated).toBeOK();
  const latest = Schema.decodeUnknownSync(Announcement)(await updated.json());

  await expect(editor.getByText(latestText)).toBeVisible();
  await expect(editor.getByRole("button", { name: "Keep my draft" })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: "Use current text" }).tap();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(latestText);
  await expect(save).toBeEnabled();

  const draftText = "Return the library books on Monday.";
  await draft.fill(draftText);
  await expect(await request.delete(item, { params: { version: latest.version } })).toBeOK();
  await expect(editor.getByRole("alert")).toContainText("removed elsewhere");
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: "Keep draft as a new post" }).tap();
  const composer = page.getByRole("dialog", { name: "Post an announcement" });
  await expect(composer.getByRole("textbox", { name: "Announcement" })).toHaveValue(draftText);
  await composer.getByRole("button", { name: "Post", exact: true }).tap();
  await expect(list.getByText(draftText)).toBeVisible();
  const notes = readAnnouncements(await (await request.get(collection)).json());
  expect(notes).toHaveLength(1);
  expect(notes[0]?.id).not.toBe(id);
  await list.getByRole("button", { name: "Close" }).tap();
  await expect(card.getByRole("button", { name: "View all (1)" })).toBeFocused();
});

test("keeps a draft editable offline and sends it after reconnecting", async ({
  context,
  page,
  emptyHousehold,
}) => {
  await page.goto(`${emptyHousehold}/today?density=wall`);
  const card = page.getByRole("region", { name: "Announcements" });
  await card.getByRole("button", { name: "Post announcement" }).tap();
  const dialog = page.getByRole("dialog", { name: "Post an announcement" });
  const draft = dialog.getByRole("textbox", { name: "Announcement" });
  await expect(draft).toBeFocused();
  const submit = dialog.getByRole("button", { name: "Post", exact: true });
  await context.setOffline(true);
  await expect(dialog.getByRole("status")).toContainText("Offline");
  await draft.fill("Take the library books on Friday.");
  await expect(submit).toBeDisabled();
  await page.keyboard.press("Escape");
  await asked(page).keep.tap();
  await expect(draft).toHaveValue("Take the library books on Friday.");
  await context.setOffline(false);
  await expect(submit).toBeEnabled();
  await submit.tap();
  const list = page.getByRole("dialog", { name: "Announcements", exact: true });
  await expect(list.getByText("Take the library books on Friday.")).toBeVisible();
});

test("the wall dim clock waits for an announcement draft and confirmation @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const id = "778b1c9c-779e-4faa-84de-6ce7888fcfe0";
  await expect(
    await request.put(`${emptyHousehold}/api/displays/${id}/night-schedule`, {
      data: { enabled: true, start: "10:00", end: "15:00", version: 0 },
    }),
  ).toBeOK();
  await page.addInitScript((displayId) => {
    window.localStorage.setItem("fridgedoor.display-id", displayId);
  }, id);
  const time = Date.parse("2026-12-12T12:00:00Z");
  await page.clock.install({ time });
  await page.goto(`${emptyHousehold}/today?density=wall`);

  const idleZone = page.locator("[data-idle-zone]");
  const card = page.getByRole("region", { name: "Announcements" });
  await expect(idleZone).toBeVisible();
  await card.getByRole("button", { name: "Post announcement" }).click();
  const composer = page.getByRole("dialog", { name: "Post an announcement" });
  const draft = composer.getByRole("textbox", { name: "Announcement" });
  const bodySize = (page.viewportSize()?.width ?? 0) >= 1920 ? "28px" : "22px";
  await expect(draft).toHaveCSS("font-size", bodySize);
  const wake = page.getByRole("button", { name: "Wake display" });
  await draft.fill("Take bread out of the freezer.");
  await expect(card).toHaveAttribute("data-prevent-idle", "");
  await page.clock.fastForward(125_000);
  await expect(wake).toBeHidden();
  await expect(draft).toHaveValue("Take bread out of the freezer.");
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Announcements", exact: true });
  await expect(list.getByText("Take bread out of the freezer.")).toBeVisible();
  await list.getByRole("button", { name: /^Remove / }).click();
  const confirmation = page.getByRole("dialog", { name: "Remove announcement?" });
  await page.clock.fastForward(125_000);
  await expect(wake).toBeHidden();
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await list.getByRole("button", { name: "Close" }).click();
  await expect(card).not.toHaveAttribute("data-prevent-idle");
  await expect(idleZone).toBeVisible();
  await page.clock.runFor(125_000);
  await expect(wake).toBeVisible();
});
