import { expect, it } from "@effect/vitest";
import { AllowancePayment } from "@fridgedoor/domain/allowances";
import { Effect, Schema } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import { AllowanceSettings } from "#allowances/components/allowance-settings";
import { allowanceFixture, allowanceProps } from "./allowance-settings.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const markPaid = button("Mark paid for Ada Rose");

const confirmPayment = button("Confirm paid");

const decodePayment = Schema.decodeUnknownSync(Schema.fromJsonString(AllowancePayment));

it.effect("conforms to the displayed payment and retries it after a competing refetch", () => {
  const { state, writes, changed, layer } = allowanceFixture();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    const trace: Observation[] = [{ state: { view: 1, draft: 0, serial: 0 } }];

    const revisions = [
      { balanceMinor: 250, balanceVersion: "balance-1" },
      { balanceMinor: 625, balanceVersion: "peer-1" },
      { balanceMinor: 700, balanceVersion: "peer-2" },
    ];

    const ids: string[] = [];

    const wire = (i: number) => {
      const raw = writes[i];

      if (raw === undefined) throw new Error(`Missing payment ${i}`);
      const payment = decodePayment(raw);

      if (!ids.includes(payment.requestId)) ids.push(payment.requestId);

      return {
        mode: "pay",
        id: ids.indexOf(payment.requestId) + 1,
        review:
          revisions.findIndex(
            ({ balanceVersion, balanceMinor }) =>
              payment.balanceVersion === balanceVersion &&
              payment.amountMinor === balanceMinor &&
              payment.confirmed &&
              payment.memberId === "ada",
          ) + 1,
      };
    };

    const update = Effect.fnUntraced(function* (review: number) {
      const next = revisions[review - 1];

      if (next === undefined) throw new Error(`Unknown review ${review}`);
      state.account = { ...state.account, ...next };
      yield* Effect.sync(changed);
      yield* TestHost.settle;
      trace.push({ action: "Refetch", params: [review] });
    });

    yield* play.click(button("Manage allowances"));
    yield* play.click(markPaid);
    yield* play.expect(Locator.text("Record 2.50 already paid outside fridgedoor?")).toExist();
    trace.push({ action: "Open", params: ["pay"], state: { draft: 1 } });

    state.loseReply = true;
    yield* play.click(confirmPayment);
    yield* play.expect(button("Retry same request")).toExist();
    trace.push({ action: "Confirm", state: { sent: wire(0) } });
    trace.push({ action: "Lose" });

    yield* update(2);
    yield* play.expect(Locator.text("Record 2.50 already paid outside fridgedoor?")).toExist();
    state.loseReply = false;
    yield* play.click(button("Retry same request"));
    yield* play.expect(Locator.text("Payment recorded.")).toExist();
    expect(writes[1]).toBe(writes[0]);
    trace.push({ action: "Retry", state: { sent: wire(1) } });
    trace.push({ action: "Close", state: { draft: 0 } });

    yield* play.click(markPaid);
    yield* play.expect(Locator.text("Record 6.25 already paid outside fridgedoor?")).toExist();
    trace.push({ action: "Open", params: ["pay"], state: { draft: 2 } });
    yield* update(3);
    yield* play.expect(Locator.text("Record 6.25 already paid outside fridgedoor?")).toExist();
    yield* play.click(confirmPayment);
    yield* play.expect(Locator.text("This review changed", { exact: false })).toExist();
    trace.push({ action: "Confirm", state: { sent: wire(2) } });

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const root = "AllowanceDialog";
    const dir = new URL("../../../../../.agents/skills/verify-allowances/", import.meta.url);

    const spec = {
      root,
      modules: { [root]: readFileSync(new URL(`${root}.tla`, dir), "utf8") },
      config: readFileSync(new URL("Dialog.cfg", dir), "utf8"),
    };

    const result = conform({ ...spec, trace });
    expect(result.status, JSON.stringify({ result, trace })).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const last = trace.length - 1;

    const corrupted = trace.map((entry, i) =>
      i === last ? { ...entry, state: { sent: { ...wire(2), review: 3 } } } : entry,
    );

    const mismatch = conform({ ...spec, trace: corrupted });
    expect(mismatch.status).toBe("mismatch");
    expect(mismatch.line).toBe(last + 1);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});

it.effect("rejects a refetched selection and allocates a fresh ID for another selection", () => {
  const { state, writes, changed, layer } = allowanceFixture();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AllowanceSettings, allowanceProps);
    const first = HtmlLocator.role("checkbox", { name: /Chore dishes(?!-)/ });
    const second = HtmlLocator.role("checkbox", { name: /Chore dishes-back/ });

    const decode = Schema.decodeUnknownSync(
      Schema.fromJsonString(
        Schema.Struct({
          requestId: Schema.String,
          selections: Schema.Array(Schema.Struct({ id: Schema.String, version: Schema.String })),
        }),
      ),
    );

    const request = (position: number) => decode(writes[position]);

    yield* play.click(button("Manage allowances"));
    yield* play.click(first);
    yield* play.click(button("Review selected earnings"));
    yield* play.expect(Locator.text("Add 2.50 to the balance owed?")).toExist();
    state.candidates = state.candidates.map((candidate) =>
      candidate.id === "dishes"
        ? { ...candidate, version: "refetched", amountMinor: 775 }
        : candidate,
    );
    yield* Effect.sync(changed);
    yield* TestHost.settle;
    yield* play.expect(Locator.text("Add 2.50 to the balance owed?")).toExist();
    yield* play.click(button("Confirm approval"));
    yield* play.expect(Locator.text("This review changed", { exact: false })).toExist();
    expect(request(0).selections).toEqual([{ id: "dishes", version: "dishes-1" }]);

    yield* play.click(button("Close"));
    yield* play.click(second);
    yield* play.click(button("Review selected earnings"));
    yield* play.click(button("Confirm approval"));
    yield* play.expect(Locator.text("Selected earnings approved.")).toExist();
    expect(request(1).selections).toEqual([{ id: "dishes-back", version: "dishes-back-1" }]);
    expect(request(1).requestId).not.toBe(request(0).requestId);
  }).pipe(Effect.provide([layer, TestHost.layer()]));
});
