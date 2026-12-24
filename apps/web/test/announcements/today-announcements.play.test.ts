import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AnnouncementsCases } from "./today-announcements.cases.ts";

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

it.effect("posts, edits, pins, and removes a note through the Storybook fixture", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.fromCase(AnnouncementsCases.household);
    const dialog = HtmlLocator.role("dialog");
    const dialogButton = (name: string | RegExp) => Locator.inside(dialog, button(name));
    const field = HtmlLocator.role("textbox", { name: "Announcement" });
    const status = HtmlLocator.role("status");
    const draft = "Patio lights are in the hall closet.";
    const updated = "Patio lights are on the top shelf in the hall closet.";
    const note = (text: string) => Locator.text(text, { exact: true });

    const row = (text: string) =>
      Locator.make(`announcement row for ${text}`, (root) =>
        HtmlLocator.role("listitem")
          .all(root)
          .filter((item) => note(text).all(item).length > 0),
      );

    yield* play.expect(button("View all (2)")).toExist();
    yield* play.click(button("Post announcement"));
    yield* play.type(field, "   ");
    yield* play.click(dialogButton("Post"));
    yield* play
      .expect(HtmlLocator.role("alert"))
      .toHaveText("Enter an announcement of up to 1,000 characters.");

    yield* play.type(field, draft);
    yield* play.click(dialogButton("Post"));
    yield* play.expect(status).toHaveText("Announcement posted.");

    yield* play.click(Locator.inside(row(draft), button(/^Edit /)));
    yield* play.expect(field).toHaveValue(draft);
    yield* play.type(field, updated);
    yield* play.click(dialogButton("Save changes"));
    yield* play.expect(status).toHaveText("Announcement updated.");

    const updatedRow = row(updated);
    yield* play.click(Locator.inside(updatedRow, button(/^Pin /)));
    yield* play.expect(Locator.inside(updatedRow, button(/^Unpin /))).toExist();
    yield* play.click(Locator.inside(updatedRow, button(/^Unpin /)));
    yield* play.expect(Locator.inside(updatedRow, button(/^Pin /))).toExist();

    yield* play.click(Locator.inside(updatedRow, button(/^Remove /)));
    yield* play.expect(HtmlLocator.role("heading", { name: "Remove announcement?" })).toExist();
    yield* play.click(dialogButton("Cancel"));
    yield* play.expect(note(updated)).toExist();
    yield* play.click(Locator.inside(updatedRow, button(/^Remove /)));
    yield* play.click(dialogButton("Remove announcement"));
    yield* play.expect(status).toHaveText("Announcement removed.");
    yield* play.expect(note(updated)).toHaveCount(0);

    yield* play.click(dialogButton("Close"));
    yield* play.expect(button("View all (2)")).toExist();
  }).pipe(Effect.provide(TestHost.layer())),
);
