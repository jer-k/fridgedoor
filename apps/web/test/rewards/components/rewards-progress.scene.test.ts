import { RewardsReadFailed } from "#rewards/queries/reward-read";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { RevealCatalogToggle, RewardsProgressNoDeps } from "#rewards/components/rewards-progress";
import {
  longReward,
  progressAccount,
  reachedAccount,
  retiredReward,
} from "./rewards-progress.cases.ts";

const routine = { memberId: "ada", mode: "routine" } as const;

const browse = HtmlLocator.role("button", { name: "Show rewards" });

const celebrating = Locator.attr("data-celebrating");

const progress = HtmlLocator.role("progressbar", { name: "Stars toward your reward goal" });

const goalReached = Locator.text("Goal reached!");

it.effect("celebrates a live goal crossing once and keeps an already reached goal static", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(RewardsProgressNoDeps, routine);
    scene.loaded("account", progressAccount);
    scene.expect(progress).toHaveAttributes({
      "aria-valuenow": "2",
      "aria-valuemax": "5",
      "aria-valuetext": "2 of 5 stars",
    });
    scene.expect(Locator.text("3 stars to go")).toExist();
    scene.loaded("account", progressAccount, { waiting: true });
    scene.expect(Locator.attr("aria-busy", "true")).toExist();
    scene.expect(progress).toHaveAttribute("aria-valuenow", "2");
    scene.expect(Locator.text("3 stars to go")).toExist();

    scene.loaded("account", reachedAccount);
    scene.expect(celebrating).toExist();
    scene.loaded("account", reachedAccount, { waiting: true });
    scene.expect(celebrating).toExist();
    scene.loaded("account", reachedAccount);
    scene.expect(celebrating).toExist();
    scene.expect(goalReached).toExist();

    scene.loaded("account", progressAccount);
    scene.expect(celebrating).toBeAbsent();
    scene.loaded("account", reachedAccount);
    scene.expect(celebrating).toBeAbsent();

    const reloaded = yield* HtmlScene.make(RewardsProgressNoDeps, routine);
    reloaded.loaded("account", reachedAccount);
    scene.expectMount(RevealCatalogToggle({ account: true, catalog: false }));
    reloaded.expectMount(RevealCatalogToggle({ account: true, catalog: false }));
    reloaded.expect(goalReached).toExist();
    reloaded.expect(celebrating).toBeAbsent();
  }),
);

it.effect("shows archived goals and shortfalls while browsing only active catalog entries", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(RewardsProgressNoDeps, routine);
    scene.loaded("account", {
      ...progressAccount,
      balance: { ...progressAccount.balance, earned: 1, available: 0, shortfall: 1 },
      goal: { reward: retiredReward, starsToGo: 5 },
    });
    scene.expect(Locator.text("0 stars available")).toExist();
    scene.expect(Locator.text("Your next 1 star will cover the shortfall.")).toExist();
    scene.expect(Locator.text("This reward is no longer available.")).toExist();
    scene.expect(progress).toBeAbsent();
    scene.expect(goalReached).toBeAbsent();
    scene.expect(Locator.text(longReward.name)).toBeAbsent();

    scene.loaded("account", {
      ...progressAccount,
      balance: { ...progressAccount.balance, earned: 1, available: 0, shortfall: 1 },
      goal: { reward: longReward, starsToGo: 6 },
    });
    scene.expect(progress).toHaveAttribute("aria-valuenow", "0");
    scene.expect(Locator.text("6 stars to go")).toExist();

    scene.expectMount(RevealCatalogToggle({ account: true, catalog: false }));
    scene.click(browse).loaded("catalog", [longReward, retiredReward]);
    scene.expectMount(RevealCatalogToggle({ account: true, catalog: true }));
    const catalog = HtmlLocator.role("list");
    scene.expect(Locator.inside(catalog, Locator.text(longReward.name))).toExist();
    scene.expect(Locator.inside(catalog, Locator.text("5 stars"))).toExist();
    scene.expect(Locator.inside(catalog, Locator.text(retiredReward.name))).toBeAbsent();
    scene.expect(HtmlLocator.role("button", { name: /spend|set goal|redeem/iu })).toBeAbsent();

    scene.loaded("catalog", [longReward, retiredReward], { waiting: true });
    scene.expect(Locator.attr("aria-busy", "true")).toExist();
    scene.expect(Locator.inside(catalog, Locator.text(longReward.name))).toExist();
    scene.loaded("catalog", [retiredReward]);
    scene.expect(Locator.text("There are no rewards available yet.")).toExist();
  }),
);

it.effect(
  "keeps the last balance through a transient failure and skips celebrations across a failure or member recreation",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RewardsProgressNoDeps, routine);
      scene.loaded("account", progressAccount);
      scene.loadFailed("account", new RewardsReadFailed());
      scene.expect(progress).toHaveAttribute("aria-valuenow", "2");
      scene.expect(HtmlLocator.role("button", { name: "Refresh rewards" })).toBeAbsent();

      scene.loaded("account", reachedAccount);
      scene.expect(celebrating).toBeAbsent();
      scene.loaded("account", progressAccount);
      scene.loaded("account", { ...reachedAccount, memberIncarnation: "ada-recreated" });
      scene.expect(goalReached).toExist();
      scene.expect(celebrating).toBeAbsent();

      scene.loaded("account", { ...reachedAccount, memberId: "max" });
      scene.expect(goalReached).toBeAbsent();

      scene.loaded("account", progressAccount).loaded("account", reachedAccount);
      scene.expect(celebrating).toExist();
      scene.loadFailed("account", new RewardsReadFailed());
      scene.expect(celebrating).toBeAbsent();
      scene.expect(Locator.text("5 stars available")).toExist();
      scene.loadFailed("account", new RewardsReadFailed({ permanent: true }));
      scene.expect(goalReached).toBeAbsent();
      scene.expectMount(RevealCatalogToggle({ account: false, catalog: false }));
      scene.expect(progress).toBeAbsent();
    }),
);

it.effect("keeps the balance available while offline and keeps Today read-only and quiet", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(RewardsProgressNoDeps, { memberId: "ada", mode: "today" });
    scene.loaded("account", progressAccount);
    scene.expect(Locator.text("Ada")).toExist();
    scene.expect(browse).toBeAbsent();

    scene.connectivity(false);
    scene.expect(progress).toHaveAttribute("aria-valuenow", "2");
    scene.connectivity(true);
    scene.loaded("account", reachedAccount);
    scene.expect(goalReached).toExist();
    scene.expect(celebrating).toBeAbsent();

    const everyone = yield* HtmlScene.make(RewardsProgressNoDeps, {
      memberId: null,
      mode: "today",
    });

    everyone.expect(Locator.text("Choose a person in the Today filter")).toExist();
    everyone.expect(progress).toBeAbsent();
  }),
);
