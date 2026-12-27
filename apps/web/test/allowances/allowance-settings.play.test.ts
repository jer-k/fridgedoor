import { expect, it } from "@effect/vitest";
import { Effect, Predicate } from "effect";
import { WeeklyAllowanceSource } from "@fridgedoor/domain/allowances";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AllowanceSettings } from "../../src/allowances/allowance-settings.ts";
import { allowanceFixture, allowanceProps } from "./allowance-settings.cases.ts";

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

const manage = button("Manage allowances");

const reviewed = button("Review selected earnings");

const markPaid = button("Mark paid for Ada Rose");

const retry = button("Retry same request");

const reason = HtmlLocator.role("textbox", { name: "Reason" });

const selectFront = HtmlLocator.role("checkbox", { name: /Chore dishes(?!-)/ });

const selectBack = HtmlLocator.role("checkbox", { name: /Chore dishes-back/ });

it.effect("approves two identical bonuses, replays payment and corrects the intended bonus", () => {
  const { state, writes, layer } = allowanceFixture();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.click(selectFront);
    yield* play.click(selectBack);
    yield* play.click(reviewed);
    yield* play.expect(Locator.text("Add 5.00 to the balance owed?")).toExist();
    expect(writes).toHaveLength(0);

    yield* play.click(button("Confirm approval"));
    yield* play.expect(Locator.text("Selected earnings approved.")).toExist();
    expect(state.account.balanceMinor).toBe(750);

    const back = state.entries.find(
      ({ source }) => Predicate.isTagged(source, "Chore") && source.taskId === "dishes-back",
    );

    yield* play.click(markPaid);
    expect(writes).toHaveLength(1);
    state.loseReply = true;
    yield* play.click(button("Confirm paid"));
    yield* play.expect(retry).toExist();
    expect(state.account.balanceMinor).toBe(0);
    state.loseReply = false;
    state.rejectWrite = true;
    yield* play.click(retry);
    yield* play.expect(retry).toExist();
    state.rejectWrite = false;
    yield* play.click(retry);
    expect(writes[3]).toBe(writes[1]);
    yield* play.expect(Locator.text("Payment recorded.")).toExist();
    expect(writes[2]).toBe(writes[1]);

    yield* play.click(
      button(/^Correct entry Put away.*3:30:00 PM GMT\+9.*Asia\/Tokyo.*Chore dishes-back$/),
    );
    yield* play.expect(Locator.text("Subtract 2.50 from the balance", { exact: false })).toExist();
    yield* play.type(reason, "Recorded against wrong chore");
    yield* play.click(button("Confirm correction"));
    yield* play.expect(Locator.text("Correction recorded.")).toExist();
    expect(state.entries[0]?.source).toMatchObject({ entryId: back?.id });
    expect(state.account.balanceMinor).toBe(-250);
    yield* play.expect(button(/^Correct entry Put away.*Chore dishes-back$/)).toBeAbsent();
    yield* play.expect(button(/^Correct entry Correction.*Chore dishes-back$/)).toExist();

    yield* play.click(button("Clear credit for Ada Rose"));
    yield* play.type(reason, "Household agreed to settle the credit");
    yield* play.click(button("Confirm credit clearance"));
    yield* play.expect(Locator.text("Credit cleared.")).toExist();
    expect(state.account.balanceMinor).toBe(0);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect(
  "declines only the reviewed selections and exposes the linked offset as the reversal tip",
  () => {
    const { state, writes, layer } = allowanceFixture();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
      yield* play.click(manage);
      yield* play.click(selectBack);
      yield* play.click(button("Review decline"));
      yield* play
        .expect(Locator.text("Decline 2.50 in selected earnings", { exact: false }))
        .toExist();
      expect(writes).toHaveLength(0);

      yield* play.type(reason, "Already covered separately");
      yield* play.click(button("Confirm decline"));
      yield* play.expect(Locator.text("Selected earnings declined.")).toExist();
      expect(state.account.balanceMinor).toBe(250);
      const [earning, offset] = state.entries;
      expect(offset?.decline?.earningEntryId).toBe(earning?.id);
      expect(earning?.recordedAt).toBe(offset?.recordedAt);
      yield* play.expect(button(/^Correct entry Declined earning/)).toBeAbsent();
      yield* play.expect(button(/^Correct entry Decline offset/)).toExist();
      yield* play.expect(button(/^Correct entry Payment for Ada Morgan/)).toBeAbsent();

      yield* play.click(button(/^Correct entry Decline offset/));
      yield* play.type(reason, "Undo the decline offset");
      yield* play.click(button("Confirm correction"));
      yield* play.expect(Locator.text("Correction recorded.")).toExist();
      expect(state.entries[0]?.source).toMatchObject({ entryId: offset?.id });
      expect(state.account.balanceMinor).toBe(500);
    }).pipe(Effect.provide([layer, TestHost.layer()]));
  },
);

it.effect("reports invalid writes and stale reviews separately from lost responses", () => {
  const { state, changed, writes, layer } = allowanceFixture({ unavailable: true });

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.expect(Locator.text("Couldn’t load allowance settings.")).toExist();

    state.unavailable = false;
    state.rejectWrite = true;
    yield* play.click(button("Reload allowances"));
    yield* play.click(markPaid);
    yield* play.click(button("Confirm paid"));
    yield* play
      .expect(Locator.text("The server rejected this request", { exact: false }))
      .toExist();
    yield* play.expect(retry).toBeAbsent();
    yield* play.click(button("Close"));

    state.rejectWrite = false;
    yield* play.click(markPaid);
    state.account = { ...state.account, balanceMinor: 625, balanceVersion: "peer-edit" };
    yield* Effect.sync(changed);
    yield* TestHost.settle;
    yield* play.click(button("Confirm paid"));
    yield* play.expect(Locator.text("This review changed", { exact: false })).toExist();
    expect(writes).toHaveLength(2);
    expect(state.entries).toHaveLength(1);

    yield* play.click(button("Close"));
    yield* play.click(markPaid);
    yield* play.expect(Locator.text("Record 6.25 already paid outside fridgedoor?")).toExist();
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect("keeps the bonus draft and focuses the pending approval message", () => {
  const { state, layer } = allowanceFixture({ requireBonusReview: true });

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.click(button(/^Edit bonus for/));
    const amount = HtmlLocator.role("textbox", { name: "Amount" });
    const save = button("Save bonus");

    yield* play.type(amount, "0.00");
    yield* play.click(save);
    yield* play
      .expect(
        Locator.text(
          "Ada Rose has a bonus for this chore waiting for approval. Approve or decline it before turning the bonus off.",
        ),
      )
      .toBeFocused();
    yield* play.expect(amount).toHaveValue("0.00");
    yield* play.expect(retry).toBeAbsent();
    expect(state.chore.amountMinor).toBe(250);

    yield* play.type(amount, "3.00");
    yield* play.click(save);
    yield* play.expect(Locator.text("Chore bonus saved.")).toExist();
    expect(state.chore.amountMinor).toBe(300);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect("shows both weekly dates and limits a saved bonus without personal slots to 0.00", () => {
  const { state, writes, layer } = allowanceFixture({ disableOnly: true });

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.click(button("Edit weekly rate for Ada Rose"));
    yield* play.expect(Locator.text("2026-12-28", { exact: false })).toExist();
    yield* play.expect(Locator.text("2027-01-04", { exact: false })).toExist();
    yield* play.click(button("Close"));

    yield* play.expect(Locator.text("2.50 saved · Not earning")).toExist();
    yield* play.click(button(/^Edit bonus for/));
    const amount = HtmlLocator.role("textbox", { name: "Amount" });
    const save = button("Save bonus");

    yield* play.expect(amount).toHaveAttribute("aria-invalid", "true");
    yield* play
      .expect(
        Locator.text(
          "Enter 0.00 to turn this saved bonus off. Positive amounts require personal slots.",
          { exact: false },
        ),
      )
      .toExist();
    yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
    yield* play.type(amount, "2.75");
    yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
    expect(writes).toEqual([]);
    yield* play.type(amount, "0.00");
    yield* play.click(save);
    yield* play.expect(Locator.text("Chore bonus saved.")).toExist();
    expect(state.chore.amountMinor).toBe(0);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect(
  "uses the prior board day for payment history, linked reversals and correction review",
  () => {
    const { layer } = allowanceFixture();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
      yield* play.click(manage);
      yield* play.click(markPaid);
      yield* play.click(button("Confirm paid"));
      yield* play.click(
        button(/^Correct entry Payment for Ada Rose · Dec 21, 2026.*9:00:00 PM GMT-8/),
      );
      yield* play.expect(Locator.text("recorded Dec 21, 2026", { exact: false })).toExist();
      yield* play.type(reason, "Mistaken payment");
      yield* play.click(button("Confirm correction"));
      yield* play
        .expect(button(/^Correct entry Correction.*Dec 21, 2026.*9:00:00 PM GMT-8/))
        .toExist();
      yield* play
        .expect(Locator.text("Reverses Payment · −2.50 · Dec 21, 2026", { exact: false }))
        .toExist();
      yield* play
        .expect(Locator.text("Original entry: Payment · Dec 21, 2026", { exact: false }))
        .toExist();
    }).pipe(Effect.provide([layer, TestHost.layer()]));
  },
);

it.effect("names the original week on each correction for a joint decline", () => {
  const { state, layer } = allowanceFixture();
  state.candidates = ["2026-12-07", "2026-12-14"].map((weekStart) => ({
    id: weekStart,
    version: "initial",
    amountMinor: 500,
    source: WeeklyAllowanceSource.make({ weekStart, timeZone: "UTC" }),
  }));

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    yield* play.click(manage);
    yield* play.click(HtmlLocator.role("checkbox", { name: /Week of 2026-12-07/ }));
    yield* play.click(HtmlLocator.role("checkbox", { name: /Week of 2026-12-14/ }));
    yield* play.click(button("Review decline"));
    yield* play.type(reason, "Settled previously");
    yield* play.click(button("Confirm decline"));
    yield* play.expect(button(/^Correct entry Decline offset.*Week of 2026-12-07/)).toExist();
    yield* play.expect(button(/^Correct entry Decline offset.*Week of 2026-12-14/)).toExist();
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

for (const mode of ["wake", "timer", "outage"] as const) {
  const wake = mode === "wake";
  it.effect(
    wake
      ? "refetches a changed week on wake with the timer still suspended"
      : mode === "outage"
        ? "recovers after the review read fails on Monday"
        : "refreshes an open review when its saved schedule reaches Monday",
    () => {
      const { state, layer } = allowanceFixture();
      const week = HtmlLocator.role("checkbox", { name: /Week of 2026-12-14/, checked: false });
      state.account = {
        ...state.account,
        weekly: {
          ...state.account.weekly,
          nextEffectiveFrom: "2026-12-21",
          nextPayableFrom: "2026-12-28",
        },
      };
      const candidates = state.candidates;
      state.candidates = [];

      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-12-20T23:59:59Z"));
        const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
        yield* play.click(manage);
        yield* play.expect(markPaid).toExist();
        yield* play.expect(week).toBeAbsent();
        yield* play.click(button("Edit weekly rate for Ada Rose"));
        yield* play.type(HtmlLocator.role("textbox", { name: "Amount" }), "9.25");

        if (wake) yield* TestHost.setVisible(false);
        state.candidates = candidates;
        state.account = {
          ...state.account,
          weekly: {
            ...state.account.weekly,
            version: "monday",
            nextEffectiveFrom: "2026-12-28",
            nextPayableFrom: "2027-01-04",
          },
        };

        state.unavailable = mode === "outage";

        if (wake) yield* TestHost.setVisible(true);
        else yield* TestClock.adjust("1 second");

        if (mode === "outage") {
          yield* TestHost.settle;
          yield* play.expect(week).toBeAbsent();
          state.unavailable = false;
          yield* TestClock.adjust("30 seconds");
        }

        yield* TestHost.settle;
        yield* play.expect(week).toExist();
        yield* play.expect(Locator.text("A new rate starts Monday 2026-12-21 in UTC.")).toExist();
        yield* play.click(button("Save rate"));
        yield* play.expect(Locator.text("This review changed", { exact: false })).toExist();
        expect(state.account.weekly.amountMinor).toBe(500);
        yield* play.click(button("Close"));
        yield* play.click(button("Discard"));
        yield* play.expect(week).toExist();
        yield* play.click(button("Edit weekly rate for Ada Rose"));
        yield* play.expect(Locator.text("A new rate starts Monday 2026-12-28 in UTC.")).toExist();
      }).pipe(Effect.provide([layer, TestHost.layer()]));
    },
  );
}
