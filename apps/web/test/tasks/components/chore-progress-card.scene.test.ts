import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  ChoreProgressCardExample,
  ChoreProgressCardExampleMessage,
} from "./chore-progress-card.cases.ts";

const checkbox = (name: string) => HtmlLocator.role("checkbox", { name });

const count = HtmlLocator.role("status");

const progress = Locator.attr("role", "progressbar");

const shared = checkbox("Set the table, Ada, Max");

it.effect("counts shared and individual slots once across repeated occurrences", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ChoreProgressCardExample, { sample: "mixed" });

    scene
      .expect(count)
      .toHaveText("1 of 4 done")
      .expect(progress)
      .toHaveAttributes({ "aria-valuenow": "1", "aria-valuemax": "4" })
      .expect(shared)
      .toHaveCount(1)
      .expect(checkbox("Pack swim bag, Ada · Morning"))
      .toBeChecked()
      .expect(checkbox("Pack swim bag, Max · Morning"))
      .toBeChecked(false)
      .expect(checkbox("Water the herbs"))
      .toHaveAttributes({ "aria-description": "Skipped", "aria-checked": "false" })
      .expect(checkbox("Water the herbs"))
      .toBeDisabled()
      .expect(checkbox("Hang up the towels"))
      .toHaveAttributes({ "aria-description": "Missed", "aria-checked": "false" })
      .expect(checkbox("Hang up the towels"))
      .toBeDisabled()
      .expect(checkbox("Take out recycling"))
      .toHaveAttributes({ "aria-description": "Late" })
      .expect(checkbox("Take out recycling"))
      .toBeDisabled(false);
  }),
);

it.effect("passes the shared slot and the exact personal assignment back to the caller", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ChoreProgressCardExample, { sample: "mixed" });
    const personal = checkbox("Pack swim bag, Ada · Morning");

    yield* play.click(shared);
    yield* play.expect(count).toHaveText("2 of 4 done");
    yield* play.click(personal);
    yield* play.expect(count).toHaveText("1 of 4 done");

    expect(play.root.emitted).toEqual([
      ChoreProgressCardExampleMessage.ToggledChore({
        target: { taskId: "table", occurrenceKey: "once", partOfDay: null, memberId: null },
        checked: true,
      }),
      ChoreProgressCardExampleMessage.ToggledChore({
        target: {
          taskId: "swim-bag",
          occurrenceKey: "once",
          partOfDay: "morning",
          memberId: "ada",
        },
        checked: false,
      }),
    ]);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("holds only the pending action and keeps the empty card navigable", () =>
  Effect.gen(function* () {
    const pending = yield* HtmlScene.make(ChoreProgressCardExample, { sample: "saving" });
    const noChores = yield* HtmlScene.make(ChoreProgressCardExample, { sample: "empty" });

    pending
      .expect(shared)
      .toBeDisabled()
      .expect(shared)
      .toHaveAttributes({ "aria-busy": "true", "aria-description": "Saving…" })
      .expect(checkbox("Pack swim bag, Max · Morning"))
      .toBeDisabled(false);

    noChores
      .expect(count)
      .toBeAbsent()
      .expect(Locator.text("No chores to show."))
      .toExist()
      .expect(progress)
      .toBeAbsent()
      .expect(HtmlLocator.role("link", { name: "Open task board" }))
      .toHaveAttributes({ href: "/tasks" });
  }),
);
