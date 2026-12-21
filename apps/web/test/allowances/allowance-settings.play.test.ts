import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AllowanceSettings } from "../../src/allowances/allowance-settings.ts";
import { allowanceFixture, allowanceProps, longChore } from "./allowance-settings.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const manage = button("Manage allowances");

const review = button("Review selected earnings");

const markPaid = button("Mark paid");

it.effect("selects one bonus, replays a dropped approval and confirms payment separately", () => {
  const { state, writes, layer } = allowanceFixture();
  state.loseReply = true;

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.click(HtmlLocator.role("checkbox", { name: new RegExp(longChore) }));
    yield* play.click(review);
    yield* play.expect(HtmlLocator.role("dialog", { name: "Approve earnings" })).toExist();
    expect(writes).toHaveLength(0);

    yield* play.click(button("Confirm approval"));
    yield* play.expect(button("Retry same request")).toExist();
    expect(state.account.balanceMinor).toBe(400);

    state.loseReply = false;
    yield* play.click(button("Retry same request"));
    yield* play.expect(Locator.text("Selected earnings approved.")).toExist();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toBe(writes[0]);
    expect(state.entries).toHaveLength(2);

    yield* play.click(markPaid);
    yield* play.expect(HtmlLocator.role("dialog", { name: "Record payment" })).toExist();
    expect(writes).toHaveLength(2);

    yield* play.click(button("Confirm paid"));
    yield* play.expect(Locator.text("Payment recorded.")).toExist();
    expect(state.account.balanceMinor).toBe(0);
    expect(writes).toHaveLength(3);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect(
  "surfaces a read failure, recovers, and rejects a payment after a peer changes the balance",
  () => {
    const { state, changed, writes, layer } = allowanceFixture({ unavailable: true });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
      yield* play.click(manage);
      yield* play.expect(Locator.text("Couldn’t load allowance settings.")).toExist();

      state.unavailable = false;
      yield* play.click(button("Reload allowances"));
      yield* play.click(markPaid);

      state.account = { ...state.account, balanceMinor: 625, balanceVersion: "peer-edit" };
      yield* Effect.sync(changed);
      yield* TestHost.settle;
      yield* play.click(button("Confirm paid"));
      yield* play
        .expect(Locator.text("This review changed. Close it and check the latest details."))
        .toExist();
      expect(writes).toHaveLength(1);
      expect(state.entries).toHaveLength(1);

      yield* play.click(button("Close"));
      yield* play.click(markPaid);
      yield* play
        .expect(Locator.text("Record 625 minor units already paid outside fridgedoor?"))
        .toExist();
    }).pipe(Effect.provide([layer, TestHost.layer()]));
  },
);
