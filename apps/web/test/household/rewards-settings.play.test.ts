import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RewardsSettings } from "../../src/household/rewards-settings.ts";
import { rewardsFixture, rewardsProps, stargazing } from "./rewards-settings.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const spend = button("Spend stars");

const review = button("Review redemption");

const manage = button("Manage rewards");

const confirmed = HtmlLocator.role("heading", { name: "Reward redeemed" });

it.effect("retries the same confirmed redemption after the price and balance change", () => {
  const { state, redemptions, layer } = rewardsFixture();
  state.loseResponse = true;

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);

    yield* play.click(manage);
    yield* play.expect(Locator.text("Previous membership", { exact: false })).toExist();
    yield* play.expect(Locator.text("Dec 14, 2026", { exact: false })).toExist();
    yield* play.expect(Locator.text("Archived reward", { exact: false })).toExist();
    yield* play.click(review);
    yield* play.expect(HtmlLocator.role("dialog", { name: "Confirm redemption" })).toExist();
    expect(redemptions).toHaveLength(0);

    yield* play.click(spend);
    yield* play.expect(button("Retry redemption")).toExist();
    yield* play.expect(confirmed).toBeAbsent();

    const archived = { ...stargazing, archived: true, starCost: 10, version: "reward-2" };
    state.catalog = state.catalog.map((reward) => (reward.id === archived.id ? archived : reward));
    state.member = {
      ...state.member,
      balance: { earned: 2, spent: 3, available: 0, shortfall: 1, version: "shortfall" },
      goal: { reward: archived, starsToGo: 11 },
    };

    yield* play.click(button("Retry redemption"));
    yield* play.expect(confirmed).toExist();
    expect(redemptions).toHaveLength(2);
    expect(redemptions[1]).toBe(redemptions[0]);
    expect(state.history).toHaveLength(2);

    yield* play.click(button("Done"));
    yield* play
      .expect(Locator.text("New stars cover the shortfall before they become available."))
      .toExist();
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect("keeps a changed review from spending again without a new confirmation", () => {
  const { state, redemptions, layer } = rewardsFixture();
  state.rejectRedemption = true;

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);

    yield* play.click(manage);
    yield* play.click(review);
    yield* play.click(spend);
    yield* play.expect(HtmlLocator.role("alert")).toHaveText(/balance or reward changed/);
    yield* play.expect(spend).toBeAbsent();
    yield* play.expect(confirmed).toBeAbsent();
    yield* play.click(button("Cancel"));
    yield* play.click(review);
    expect(redemptions).toHaveLength(1);

    yield* play.click(button("Cancel"));
    yield* play.click(button("Edit reward"));

    const name = HtmlLocator.role("textbox", { name: "Reward name" });

    yield* play.type(name, "My edited reward");
    state.catalog = state.catalog.map((reward) =>
      reward.id === stargazing.id
        ? { ...reward, name: "Server edit", version: "reward-2" }
        : reward,
    );
    yield* play.click(button("Refresh rewards"));
    yield* play.expect(button("Use latest version")).toExist();
    yield* play.expect(name).toHaveValue("My edited reward");
    yield* play.expect(button("Save reward")).toBeDisabled();
    yield* play.click(button("Use latest version"));
    yield* play.expect(name).toHaveValue("My edited reward");
    yield* play.click(button("Cancel"));
    yield* play.expect(HtmlLocator.role("heading", { name: "Server edit" })).toExist();
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect("sets and clears a goal without spending, and keeps archived rewards in history", () => {
  const { state, redemptions, layer } = rewardsFixture();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);
    const goal = HtmlLocator.role("combobox", { name: "Reward goal" });

    yield* play.click(manage);
    yield* play.click(button("Clear goal"));
    yield* play.expect(Locator.text("No goal set.")).toExist();
    yield* play.change(goal, stargazing.id);
    yield* play.click(button("Set goal"));
    yield* play.expect(Locator.text("Goal reached. Review redemption to spend stars.")).toExist();
    expect(redemptions).toEqual([]);

    yield* play.click(button("Archive reward"));
    yield* play.click(button("Confirm archive"));
    yield* play.expect(review).toBeAbsent();
    yield* play.expect(Locator.text("Choose an active reward or clear this goal.")).toExist();
    yield* play.expect(Locator.text("Archived reward", { exact: false })).toExist();
    expect(state.member.balance).toMatchObject({ earned: 5, spent: 0, available: 5, shortfall: 0 });
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});
