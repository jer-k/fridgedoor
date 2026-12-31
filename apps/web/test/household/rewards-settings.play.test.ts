// @vitest-environment happy-dom
import { expect, it } from "@effect/vitest";
import { Deferred, Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RewardsSettings, RewardsSettingsMessage } from "../../src/household/rewards-settings.ts";
import { rewardsFixture, rewardsProps, stargazing } from "./rewards-settings.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const spend = button("Spend stars");

const review = button("Review redemption");

const manage = button("Manage rewards");

const stargazingOption = HtmlLocator.role("option", { name: `${stargazing.name} · 3 stars` });

const confirmed = HtmlLocator.role("heading", { name: "Reward redeemed" });

const pendingKey = "fridgedoor.pending-reward-redemption";

it.effect("retries the same confirmed redemption after the price and balance change", () => {
  const { state, redemptions, layer } = rewardsFixture();
  state.loseResponse = true;

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);

    yield* play.expect(HtmlLocator.role("heading", { name: "Member rewards", level: 2 })).toExist();
    yield* play.click(manage);
    yield* play.expect(HtmlLocator.role("heading", { name: "Reward catalog", level: 3 })).toExist();
    yield* play.expect(Locator.text("Previous membership", { exact: false })).toExist();
    yield* play.expect(Locator.text("Dec 14, 2026", { exact: false })).toExist();
    yield* play.expect(Locator.text("Archived reward", { exact: false })).toExist();
    yield* play.click(review);
    yield* play.expect(HtmlLocator.role("dialog", { name: "Redeem?" })).toExist();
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

it.effect("requires an explicit new price to edit an older reward above the limit", () => {
  const { state, layer } = rewardsFixture();
  state.catalog = [{ ...stargazing, starCost: 1000 }];
  state.history = state.history.map((receipt) => ({ ...receipt, starCost: 1000 }));

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);
    yield* play.click(manage);
    yield* play.click(button("Edit reward"));
    const cost = HtmlLocator.role("textbox", { name: "Star cost" });
    const save = button("Save reward");

    yield* play.expect(Locator.text("Current cost is 1000 stars")).toExist();
    yield* play.expect(cost).toHaveValue("");
    yield* play.type(HtmlLocator.role("textbox", { name: "Reward name" }), "Family movie");
    yield* play.expect(save).toBeDisabled();
    yield* play.type(cost, "999");
    yield* play.click(save);
    yield* play.expect(save).toBeAbsent();
    expect(state.catalog[0]?.starCost).toBe(999);
    expect(state.history[0]?.starCost).toBe(1000);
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
    yield* play.click(goal);
    yield* play.click(stargazingOption);
    yield* play.click(button("Set goal"));
    yield* play.expect(Locator.text("Goal reached. Review redemption to spend stars.")).toExist();
    yield* play.expect(Locator.text("100%")).toBeAbsent();
    yield* play
      .expect(HtmlLocator.role("progressbar", { name: "Reward goal progress" }))
      .toHaveAttribute("aria-valuetext", "100%");
    expect(redemptions).toEqual([]);

    yield* play.click(button("Archive reward"));
    yield* play.click(button("Confirm archive"));
    yield* play.expect(review).toBeAbsent();
    yield* play.expect(Locator.text("Choose an active reward or clear this goal.")).toExist();
    yield* play.expect(Locator.text("Archived reward", { exact: false })).toExist();
    expect(state.member.balance).toMatchObject({ earned: 5, spent: 0, available: 5, shortfall: 0 });
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect(
  "keeps an unconfirmed request after deferral and reload until its exact retry resolves",
  () => {
    const { state, redemptions, layer } = rewardsFixture();
    state.loseResponse = true;

    return Effect.gen(function* () {
      const dialog = HtmlLocator.role("dialog", { name: "Redeem?" });
      const resume = button("Resume redemption");

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => window.sessionStorage.removeItem(pendingKey)),
      );
      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);

        yield* play.click(manage);
        yield* play.click(review);
        yield* play.click(spend);
        yield* play.click(button("Retry later"));
        yield* play.expect(dialog).toBeAbsent();
        yield* play.expect(review).toBeDisabled();
        yield* play.expect(resume).toExist();
        yield* play.click(button("Manage rewards"));
        yield* play.expect(resume).toExist();
        expect(redemptions).toHaveLength(1);
        expect(window.sessionStorage.getItem(pendingKey)).not.toBeNull();
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()));

      const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);

      yield* play.expect(dialog).toBeAbsent();
      yield* play.expect(manage).toExist();
      yield* play.click(resume);
      yield* play.expect(dialog).toExist();
      yield* play.expect(spend).toBeAbsent();
      yield* play.click(button("Retry redemption"));
      yield* play.expect(confirmed).toExist();
      yield* play.click(button("Done"));
      yield* play.expect(resume).toBeAbsent();
      expect(redemptions).toEqual([redemptions[0], redemptions[0]]);
      expect(state.history).toHaveLength(2);
      expect(window.sessionStorage.getItem(pendingKey)).toBeNull();
    }).pipe(Effect.provide([layer, TestHost.layer()]));
  },
);

it.effect(
  "accepts a goal pick during a refetch and refreshes the catalog after a stale write",
  () => {
    const { state, goalWrites, layer } = rewardsFixture();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RewardsSettings, { ...rewardsProps, headingLevel: 3 });
      const select = HtmlLocator.role("combobox", { name: "Reward goal" });
      const save = button("Set goal");
      const goalField = Locator.className("rewards-goal-field");
      const catalogReady = yield* Deferred.make<void>();

      yield* play
        .expect(HtmlLocator.role("heading", { name: "Member rewards", level: 3 }))
        .toExist();
      yield* play.click(manage);
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Member stars and goals", level: 4 }))
        .toExist();
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Reward catalog", level: 4 }))
        .toExist();
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Redemption history", level: 4 }))
        .toExist();
      state.beforeCatalogRead = Deferred.await(catalogReady);
      yield* play.click(button("Refresh rewards"));
      yield* play.click(select);
      yield* play.click(stargazingOption);
      yield* play.expect(select).toHaveText(`${stargazing.name} · 3 stars`);
      yield* play.expect(save).toBeDisabled();
      yield* Deferred.succeed(catalogReady, undefined);
      yield* play.expect(save).toBeDisabled(false);

      state.catalog = state.catalog.map((reward) =>
        reward.id === stargazing.id
          ? { ...reward, name: "Stargazing at the park", starCost: 6, version: "reward-2" }
          : reward,
      );
      yield* play.click(save);
      yield* play.expect(goalField).toBeFocused();
      yield* play.expect(save).toBeDisabled();
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Discard goal change/);
      yield* play.expect(HtmlLocator.role("heading", { name: "Stargazing at the park" })).toExist();
      expect(goalWrites).toEqual([
        { goalVersion: "goal-1", reward: { id: stargazing.id, version: "reward-1" } },
      ]);
      yield* play.click(button("Discard goal change"));
      yield* play.expect(select).toHaveText("Choose a reward");
      yield* play.expect(goalField).toBeFocused();
    }).pipe(Effect.provide([layer, TestHost.layer()]));
  },
);

it.effect("keeps the reviewed amount through refetch and distinguishes a read failure", () => {
  const { state, redemptions, layer } = rewardsFixture();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(RewardsSettings, rewardsProps);
    const amount = Locator.text("Available before spending: 5 stars.");
    const catalogReady = yield* Deferred.make<void>();

    yield* play.click(manage);
    yield* play.click(review);
    state.beforeCatalogRead = Deferred.await(catalogReady);
    play.root.send(RewardsSettingsMessage.Refreshed());
    yield* play.expect(amount).toExist();
    yield* play.expect(spend).toBeDisabled();
    yield* play.expect(Locator.text("Checking the latest balance and reward…")).toExist();

    state.catalogReadFailed = true;
    yield* Deferred.succeed(catalogReady, undefined);
    yield* play.expect(amount).toExist();
    yield* play.expect(Locator.text("Couldn’t check the latest balance and reward")).toExist();

    state.catalogReadFailed = false;
    state.catalog = state.catalog.map((reward) =>
      reward.id === stargazing.id ? { ...reward, starCost: 4, version: "reward-2" } : reward,
    );
    play.root.send(RewardsSettingsMessage.Refreshed());
    yield* play.expect(Locator.text("The balance or reward changed")).toExist();
    yield* play.expect(spend).toBeDisabled();
    expect(redemptions).toHaveLength(0);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});
