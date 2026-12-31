import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { LibraryCases, librarySections } from "./library.cases.ts";
import { showcaseGroups, type Showcase } from "./showcase.ts";

const modules = import.meta.glob<{ readonly showcase?: Showcase }>(
  ["./*.cases.ts", "!./library.cases.ts", "!./sheet.cases.ts"],
  { eager: true },
);

describe("Library overview", () => {
  it("finds a showcase in every active component's cases file", () => {
    expect(Object.keys(modules).length).toBeGreaterThan(0);

    for (const [path, { showcase }] of Object.entries(modules)) {
      expect(showcase, `${path} must export \`showcase\``).toBeDefined();
      expect(showcaseGroups).toContain(showcase?.group);
      expect(showcase?.name).toBeTruthy();
      expect(showcase?.component).toBeDefined();
    }
  });

  it("orders groups, then names, and leaves out empty groups", () => {
    const groups = librarySections.map((section) => section.group);

    expect(
      librarySections.flatMap(({ showcases }) => showcases.map(({ name }) => name)),
    ).not.toContain("Sheet");
    expect(groups).toEqual(showcaseGroups.filter((group) => groups.includes(group)));

    for (const { showcases } of librarySections) {
      const names = showcases.map((showcase) => showcase.name);

      expect(showcases.length).toBeGreaterThan(0);
      expect(names).toEqual(names.toSorted((first, second) => first.localeCompare(second)));
    }
  });

  it.effect("draws each showcase under an anchored heading with a link to it", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        LibraryCases.overview.component,
        LibraryCases.overview.props,
      );

      scene
        .expect(HtmlLocator.role("link", { name: "Button" }))
        .toHaveAttribute("href", "#library-button")
        .expect(HtmlLocator.role("heading", { name: "Actions", level: 2 }))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "Button", level: 2 }))
        .toExist()
        .expect(Locator.attr("id", "library-button"))
        .toExist();
    }),
  );
});
