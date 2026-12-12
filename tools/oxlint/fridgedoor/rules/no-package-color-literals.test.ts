import { RuleTester } from "oxlint/plugins-dev";

import { noPackageColorLiteralsRule } from "./no-package-color-literals.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const source = "packages/calendar/src/ui/week.ts";

const error = { messageId: "color" };

tester.run("fridgedoor/no-package-color-literals", noPackageColorLiteralsRule, {
  valid: [
    { filename: source, code: "const link = 'https://example.org/page#abc';" },
    { filename: source, code: "const link = { href: '#abc' }; const id = `#face`;" },
    { filename: source, code: "document.querySelector('main #abc');" },
    { filename: source, code: "document.querySelectorAll(`#face, ${selector}`);" },
    { filename: source, code: "element.closest('section #abc');" },
    { filename: source, code: "element.matches('#abcd, #face');" },
    { filename: source, code: "element.webkitMatchesSelector('main #abc');" },
    { filename: source, code: "new URL('#abc', base);" },
    { filename: source, code: "const ref = 'url(#abc)'; const id = '#calendar';" },
    { filename: source, code: "const label = 'Orange'; const team = { name: 'Red' };" },
    { filename: source, code: "const transparency = 'transparent';" },
    { filename: source, code: "const style = { color: 'var(--red)', background: 'url(red)' };" },
    {
      filename: source,
      code: "const tag = '#abcdef-more'; const raw = `--event-color: ${color}`;",
    },
    { filename: "packages/calendar/test/ui/week.cases.ts", code: "const color = '#abc';" },
    { filename: "packages/calendar/src/fixtures/calendar.ts", code: "const color = '#abc';" },
    { filename: "packages/calendar/src/testing.ts", code: "const color = '#abc';" },
    { filename: "packages/calendar/src/ui/week.test.ts", code: "const color = '#abc';" },
    { filename: "apps/web/src/components/calendar.ts", code: "const color = '#abc';" },
  ],
  invalid: [
    "const color = '#abc';",
    "const color = '#abcd';",
    "const color = '#008080';",
    "const style = 'border: 1px solid #008080ff';",
    "const style = `box-shadow: ${offset} 0 #abc`;",
    "const style = `rgb(${red} 0 0)`;",
    "const style = 'rgba(1, 2, 3, 0.4)';",
    "const style = 'hsl(130 10% 20%)';",
    "const style = 'oklch(68% 0.14 220)';",
    "const style = 'oklab(68% 0.02 -0.1)';",
    "const style = 'lab(68% 5 -20)';",
    "const style = 'lch(68% 20 220)';",
    "const style = 'hwb(220 15% 20%)';",
    "const style = 'color(display-p3 0.2 0.4 0.8)';",
    "element.setAttribute('style', 'color: #abc');",
    "const style = 'color-mix(in srgb, var(--accent) 20%, transparent)';",
    "const style = 'light-dark(var(--day), var(--night))';",
    "const style = 'contrast-color(var(--surface))';",
    "const color = 'red';",
    "const style = { background: 'RebeccaPurple' };",
    "const style = { backgroundColor: `var(--surface, white)` };",
    "const style = { 'border-color': 'transparent' };",
    "const style = { border: '1px solid navy' };",
    "element.setAttribute('style', 'color: blue;');",
  ].map((code) => ({ code, filename: source, errors: [error] })),
});
