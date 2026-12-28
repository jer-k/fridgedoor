import { resolve } from "node:path";
import { RuleTester } from "oxlint/plugins-dev";

import { requireExportJsdocRule } from "./require-export-jsdoc.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const error = { messageId: "missingJsdoc" };

tester.run("fridgedoor/require-export-jsdoc", requireExportJsdocRule, {
  valid: [
    { filename: resolve("packages/domain/src/tasks.ts"), code: "export const limit = 1;" },
    {
      filename: resolve("packages/components/src/dnd/geometry.ts"),
      code: "export const internal = 1;",
    },
    { filename: resolve("packages/calendar/src/private.ts"), code: "export const internal = 1;" },
    {
      filename: resolve("packages/calendar/src/rrule.ts"),
      code: "export default function internal() {}",
    },
    ...[
      "/** A nonzero limit. */\nexport const limit = 1;",
      "/** A supported mode. */\nexport type Mode = 'on' | 'off';",
      "/** Fields accepted by the reader. */\nexport interface Options {}",
      "/** Service instance constructor. */\nexport class Service {}",
      "/** Default reader. */\nexport default function read() {}",
      "/** Default reader. */\nconst read = () => {};\nexport default read;",
      "/** Local constant. */\nconst local = 1;\nexport { local as value };",
      "/** Local type. */\ntype Local = number;\nexport type { Local as Value };",
      "/** Local interface. */\ninterface Local {}\nexport type { Local as Value };",
      "export { default } from './service';\nexport type { Options } from './service';",
      "export * from './service';",
      "import { value } from './service';\nexport { value };",
      "const privateValue = 1;",
    ].map((code) => ({ code, filename: resolve("packages/components/src/pager.ts") })),
  ],
  invalid: [
    {
      filename: resolve("packages/storybook-effect-ui/src/actions.ts"),
      code: "export type StoryEvent = string;",
      errors: [error],
    },
    {
      filename: resolve("packages/components/src/dnd/geometry.ts"),
      code: "export interface Point {}",
      errors: [error],
    },
    {
      filename: resolve("packages/calendar/src/rrule.ts"),
      code: "const x = 1; export { x as formatRRule };",
      errors: [error],
    },
    { code: "export const limit = 1;", errors: [error] },
    { code: "export function read() {}", errors: [error] },
    { code: "export class Service {}", errors: [error] },
    { code: "export interface Options {}", errors: [error] },
    { code: "export type Mode = 'on' | 'off';", errors: [error] },
    { code: "// Counts items.\nexport const count = 1;", errors: [error] },
    { code: "/** Detached. */\n\nexport const count = 1;", errors: [error] },
    { code: "const local = 1;\n/** On the export list. */\nexport { local };", errors: [error] },
    { code: "type Local = number;\nexport type { Local };", errors: [error] },
    { code: "interface Local {}\nexport { type Local };", errors: [error] },
    { code: "const { value } = source;\nexport { value };", errors: [error] },
    { code: "export default class {}", errors: [error] },
    { code: "const read = () => {};\nexport default read;", errors: [error] },
    { code: "export const local = 1;\nexport { local as value };", errors: [error] },
  ].map((test) => ({ filename: resolve("packages/components/src/pager.ts"), ...test })),
});
