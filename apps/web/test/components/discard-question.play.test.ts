import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { DiscardQuestionCases, DiscardQuestionExampleMessage } from "./discard-question.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const editor = HtmlLocator.role("dialog", { name: "Rename list" });

const question = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

it.layer(TestHost.layer())("Discard Question", (it) => {
  it.effect("keeps a draft, discards it, and lets Cancel close without asking", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DiscardQuestionCases.unsaved);
      const name = HtmlLocator.label("List name");

      yield* play.click(button("Edit unsaved name"));
      yield* play.expect(name).toHaveValue("Weekly groceries");
      play.root.send(DiscardQuestionExampleMessage.RequestedClose());
      yield* TestHost.settle;
      yield* play.expect(question).toExist();
      yield* play.click(button("Keep editing"));
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(name).toHaveValue("Weekly groceries");

      play.root.send(DiscardQuestionExampleMessage.RequestedClose());
      yield* TestHost.settle;
      yield* play.click(button("Discard"));
      yield* play.expect(editor).toBeAbsent();
      yield* play.click(button("Edit unsaved name"));
      yield* play.expect(name).toHaveValue("Groceries");
      yield* play.type(name, "Market list");
      yield* play.click(button("Cancel"));
      yield* play.expect(editor).toBeAbsent();
      yield* play.expect(question).toBeAbsent();
    }),
  );

  it.effect("explains an unconfirmed save and saves only in the fixture", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DiscardQuestionCases.unconfirmed);
      const name = HtmlLocator.label("List name");

      yield* play.click(button("Review unconfirmed save"));
      play.root.send(DiscardQuestionExampleMessage.RequestedClose());
      yield* TestHost.settle;
      yield* play
        .expect(
          Locator.inside(
            HtmlLocator.role("alertdialog", { name: "Close without retrying?" }),
            Locator.text("Your changes may already be saved."),
          ),
        )
        .toExist();
      yield* play.click(button("Keep editing"));
      yield* play.type(name, "Sunday errands");
      yield* play.click(button("Save"));
      yield* play.expect(editor).toBeAbsent();
      yield* play.expect(Locator.text("Saved name: Sunday errands", { exact: true })).toExist();
      yield* play.click(button("Review unconfirmed save"));
      yield* play.expect(name).toHaveValue("Sunday errands");
    }),
  );
});
