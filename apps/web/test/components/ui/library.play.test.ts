import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { LibraryCases } from "./library.cases.ts";

const landmarks = [
  "banner",
  "complementary",
  "contentinfo",
  "form",
  "main",
  "navigation",
  "region",
  "search",
] as const;

describe("Library overview with every showcase drawn", () => {
  it.effect("names each landmark once", () =>
    Effect.gen(function* () {
      const { root } = yield* HtmlPlay.fromCase(LibraryCases.overview);

      const names = landmarks.flatMap((role) =>
        root
          .all(HtmlLocator.role(role))
          .map((node) => `${role} "${HtmlLocator.nameOf(root.container, node)}"`),
      );

      const repeated = names.filter((name, index) => names.indexOf(name) !== index);

      expect(names).toContain('region "Notes"');
      expect(repeated, "rename these in the showcase you are adding").toEqual([]);
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("skips no heading level", () =>
    Effect.gen(function* () {
      const { root } = yield* HtmlPlay.fromCase(LibraryCases.overview);

      const headings = root.all(HtmlLocator.role("heading")).map((node) => ({
        level: Number(node.tag?.slice(1)),
        node,
      }));

      const skipped = headings
        .filter(({ level }, index) => level > (headings[index - 1]?.level ?? 0) + 1)
        .map(({ level, node }) => ({ level, name: HtmlLocator.nameOf(root.container, node) }));

      expect(root.all(HtmlLocator.role("heading", { name: "Notes" }))).not.toHaveLength(0);
      expect(skipped, "a showcase's own headings start at level 3").toEqual([]);
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
