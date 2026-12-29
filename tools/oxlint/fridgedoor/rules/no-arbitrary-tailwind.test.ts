import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vitest";

import { kitVariables, noArbitraryTailwindRule } from "./no-arbitrary-tailwind.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

const library = "apps/web/src/components/ui/menu.ts";

const error = { messageId: "arbitrary" };

const strings = (...classes: ReadonlyArray<string>) =>
  classes.map((name) => `const classes = ${JSON.stringify(name)};`);

const layout = strings(
  "grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_1fr_auto]",
  "md:grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]",
  "auto-rows-[minmax(3rem,auto)] col-[2/-1] row-start-[4]",
  "top-[env(safe-area-inset-top)] -translate-x-[50%] inset-e-[10%]",
  "w-[32rem] max-w-[min(100%,48rem)] min-h-[calc(100dvh-4rem)]",
  "size-[1.2em] aspect-[4/3] basis-[35%]",
  "max-inline-[45ch] min-block-[50dvh] inset-bs-[env(safe-area-inset-top)]",
  "grid-cols-[repeat(auto-fit,minmax(min(100%,--spacing(28)),1fr))]",
);

const offScale = strings(
  "p-[13px]",
  "-mx-[2px]",
  "gap-x-[7px]",
  "space-y-[9px]",
  "text-[17px]",
  "hover:bg-[#228855]",
  "border-[3px]",
  "rounded-t-[11px]",
  "shadow-[0_1px_3px_black]",
  "leading-[1.23]",
  "bg-ink/[0.3]",
  "[grid-template-columns:auto_1fr]",
  "[&>button]:w-[33px]",
  "min-[400px]:grid-cols-[auto_1fr]",
  "grid-cols-[var(--unknown)]",
  "bg-[rgb(0,0,0)]/50",
  "text-ink/[0.25]",
  "z-[9999]",
);

tester.run("fridgedoor/no-arbitrary-tailwind", noArbitraryTailwindRule, {
  valid: [
    ...[feature, library].flatMap((filename) => layout.map((code) => ({ code, filename }))),
    ...strings(
      "flex gap-3 hover:bg-fill motion-safe:active:scale-97 -mt-2 w-1/2",
      "[data-part='panel']",
      '[data-carousel-root] button:is([data-part="next"]):focus-visible',
      '[aria-label="Photo carousel"] > a[href]',
      "[data-theme]:hover",
      "input:not([type=checkbox])",
      "var(--fd-orchard-ink)",
      "color-mix(in srgb, var(--a) 9%, transparent)",
      "^item-[0-9]+$",
      "The list [optional] is empty.",
      "M5 12h14",
    ).map((code) => ({ code, filename: feature })),
    ...strings(
      "w-(--anchor-width) max-h-(--available-height)",
      "origin-[var(--transform-origin)]",
      "data-[side=top]:translate-y-[50%] *:min-w-0",
      "data-[side=top]:mt-2 group-data-[open=true]:opacity-0 aria-[current=page]:text-accent",
    ).map((code) => ({ code, filename: library })),
    { filename: "apps/web/test/tasks/board.cases.ts", code: "const classes = 'w-[3px]';" },
    { filename: "packages/components/src/pager.ts", code: "const classes = 'w-[3px]';" },
  ],
  invalid: [
    ...[feature, library].flatMap((filename) =>
      offScale.map((code) => ({ code, filename, errors: [error] })),
    ),
    ...[
      ...strings(
        "text-[13px]",
        "flex w-(--x)",
        "[mask:none]",
        "[&_p]:mt-2",
        "[@media(hover:hover)]:underline",
        "min-[400px]:flex",
        "hover:!-mt-[3px]",
        "data-[side=top]:mt-2",
        "w-(--anchor-width)",
        "*:p-3",
        "md:**:w-[10rem]",
      ),
      "const classes = `gap-2 text-[13px] ${extra}`;",
      "const classes = `${extra} p-[3px]`;",
    ].map((code) => ({ code, filename: feature, errors: [error] })),
    ...strings(
      "w-(--x)",
      "text-[13px]",
      "w-[var(--x)]",
      "w-[calc(var(--anchor-width)-2px)]",
      "p-(--anchor-width)",
      "[width:var(--anchor-width)]",
      "[&_p]:mt-2",
      "has-[>svg]:pl-2",
    ).map((code) => ({ code, filename: library, errors: [error] })),
  ],
});

describe("kit variables", () => {
  it("are all still set by the installed kit", () => {
    const root = fileURLToPath(
      new URL("../../../../apps/web/node_modules/effect/src/ui", import.meta.url),
    );

    const source = ["kit", "kit/internal", "internal", "html/internal"]
      .flatMap((folder) =>
        readdirSync(`${root}/${folder}`, { withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => readFileSync(`${root}/${folder}/${entry.name}`, "utf8")),
      )
      .join("\n");

    for (const name of kitVariables) {
      const stems = [
        name,
        name.replace(/-[a-z]+$/u, "-${"),
        name.replace(/-[a-z]+-[a-z]+$/u, "-${"),
      ];

      expect(
        stems.some((stem) => source.includes(stem)),
        name,
      ).toBe(true);
    }
  });
});
