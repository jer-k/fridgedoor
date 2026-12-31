import { expect, it } from "@effect/vitest";
import { ListKitchenTimers } from "#kitchen-timers/queries/list-kitchen-timers";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import { KitchenTimers } from "#kitchen-timers/components/kitchen-timers";
import { DimClock, timerHost, unit, version } from "./kitchen-timers-harness.ts";

const directory = new URL("../../../../../.agents/skills/verify-kitchen-timers/", import.meta.url);

const conforms = Effect.fnUntraced(function* (
  config: "Projection" | "Panel",
  trace: Observation[],
  index: number,
  corruptedFields: NonNullable<Observation["state"]>,
) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  yield* Effect.promise(() => init());
  const root = "KitchenTimerDisplay";

  const spec = {
    root,
    modules: { [root]: readFileSync(new URL(`${root}.tla`, directory), "utf8") },
    config: readFileSync(new URL(`${config}.cfg`, directory), "utf8"),
  };

  const accepted = conform({ ...spec, trace });
  expect(accepted.status, JSON.stringify({ accepted, trace })).toBe("conforms");
  expect(accepted.matched).toBe(trace.length);

  const corrupted = trace.map((entry, i) =>
    i === index ? { ...entry, state: { ...entry.state, ...corruptedFields } } : entry,
  );

  const mismatch = conform({ ...spec, trace: corrupted });
  expect(mismatch.status).toBe("mismatch");
  expect(mismatch.line).toBe(index + 1);
});

it.effect("conforms through a delayed read, deadline samples and shifted refetch", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;

    yield* Effect.gen(function* () {
      const dim = yield* HtmlPlay.make(DimClock, { watching: false });
      const trace: Observation[] = [];

      const observe = (step?: Omit<Observation, "state">) => {
        const guard = dim.root.query(Locator.attr("data-screensaver-timers"));
        const label = dim.root.query(Locator.attr("class", "wall-night-finished-timers"));
        const reading = dim.root.entry(ListKitchenTimers, {})?.view;

        const state: NonNullable<Observation["state"]> = {
          watched: guard !== undefined,
          guard: guard?.attrs?.["data-screensaver-timers"] ?? "blocked",
          count: label === undefined ? 0 : Number(Locator.textOf(label).split(" ")[0]),
        };

        if (reading !== undefined && AsyncResult.isSuccess(reading)) {
          state["cache"] = {
            anchor: reading.value.sampledAtMs / unit,
            received: reading.value.receivedAtMs / unit,
            "...": 0,
          };
        }

        trace.push({ ...step, state });
      };

      observe();
      host.nextRead({ lag: 2 * unit, offset: 2 * unit });
      dim.root.setProps({ watching: true });
      yield* TestHost.settle;
      observe({ action: "Mount" });
      yield* host.advance(2 * unit);
      observe({ action: "Receive", params: [2, 2] });
      yield* host.advance(unit);
      observe({ action: "Advance", params: [3] });
      host.nextRead({ lag: 2 * unit });
      yield* host.signal("changed");
      observe({ action: "Refresh", params: ["changed"] });
      yield* host.advance(2 * unit);
      observe({ action: "Receive", params: [2, 0] });
      yield* host.advance(2 * unit);
      observe({ action: "Advance", params: [7] });
      dim.root.setProps({ watching: false });
      yield* TestHost.settle;
      observe({ action: "Unmount" });

      expect(trace.map(({ state }) => state?.["count"])).toEqual([0, 0, 0, 1, 1, 1, 2, 0]);
      yield* conforms("Projection", trace, 5, { count: 2 });
    }).pipe(Effect.provide(host.tests));
  }),
);

it.effect("conforms through an unconfirmed action and the exact wire retry", () =>
  Effect.gen(function* () {
    const host = yield* timerHost;

    yield* Effect.gen(function* () {
      const panel = yield* HtmlPlay.make(KitchenTimers, {});
      const reading = panel.root.entry(ListKitchenTimers, {})?.view;

      if (reading === undefined || !AsyncResult.isSuccess(reading)) {
        throw new Error("Expected a settled kitchen timer query");
      }

      const [row] = reading.value.timers;

      if (row === undefined) throw new Error("Expected a timer to review");

      const token = (value: string) => {
        if (value !== version) throw new Error(`Unexpected timer version ${String(value)}`);

        return 1;
      };

      const sent = (index: number) => {
        const request = host.writes[index];

        if (request === undefined) throw new Error("Expected an action on the wire");

        const body = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
          request.body,
        );

        const [, id, op] = request.path.match(/^\/api\/kitchen-timers\/(\d+)\/(\w+)$/) ?? [];

        return { op, id: Number(id), version: token(body.version), name: 0, duration: 0 };
      };

      const press = (name: string) => panel.click(HtmlLocator.role("button", { name }));
      const retry = HtmlLocator.role("button", { name: "Retry timer change" });

      yield* press("Kitchen timers");
      yield* press("Pause Oven");
      yield* panel.expect(retry).toExist();
      const original = sent(0);
      yield* panel.click(retry);
      yield* panel.expect(retry).toExist();
      const repeated = sent(1);

      const trace: Observation[] = [
        { state: { read: "empty", version: 0, saving: false } },
        {
          action: "Observe",
          params: ["ok", token(row.version), row.state],
          state: { read: "ok", shown: row.state, version: token(row.version) },
        },
        { action: "Click", params: [original.op, original.version], state: { sent: original } },
        { action: "Respond", params: ["lost"], state: { saving: false, unconfirmed: original } },
        { action: "Retry", state: { sent: repeated } },
        { action: "Respond", params: ["lost"], state: { saving: false, unconfirmed: repeated } },
      ];

      expect(repeated).toEqual(original);
      yield* conforms("Panel", trace, 4, { sent: { ...repeated, version: 2 } });
    }).pipe(Effect.provide(host.tests));
  }),
);
