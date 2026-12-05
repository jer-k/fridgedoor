import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { FirstRunNoDeps } from "../../src/components/first-run.ts";

it.effect("takes its Settings destination from the parent", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(FirstRunNoDeps, { settingsHref: "/settings" });
    story
      .props({ settingsHref: "/settings?density=wall" })
      .expectNone()
      .check(({ props }) => expect(props.settingsHref).toBe("/settings?density=wall"));
  }),
);
