import { RuleTester } from "oxlint/plugins-dev";

import { noInlineCommentsRule } from "./no-inline-comments.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const error = { messageId: "inlineComment" };

tester.run("fridgedoor/no-inline-comments", noInlineCommentsRule, {
  valid: [
    "/** Describes an export. */\nexport const count = 1;",
    "/** Re-exports the documented implementation. */\nexport { count } from './count';",
    "/** Describes a type. */\ninterface Options { /** Required input. */ value: string }",
    "class Store { /** Cached entry. */ item = 0; /** Clears the entry. */ clear() {} }",
    "const settings = { /** Accept LAN clients. */ host: true };",
    "/** Docs for a decorated class. */\n@sealed\nexport class Store {}",
    "const url = 'https://example.com'; const text = '/* a string */';",
    "#!/usr/bin/env node\nconst count = 1;",
    "// @ts-expect-error: invalid input fixture\nconst count: number = 'one';",
    "// @vitest-environment happy-dom\nconst count = 1;",
    "/* eslint-disable no-console */\nconsole.log(1);",
    "// oxlint-disable-next-line no-console\nconsole.log(1);",
    '/// <reference types="node" />\nconst count = 1;',
    "const module = import(/* @vite-ignore */ path);",
    "const value = /* @__PURE__ */ create();",
    "const value = /* SAFETY: The parser validated it. */ input as User;",
    "/* SAFETY:\n * The caller validated the tag.\n */\nexport const value = input as User;",
  ],
  invalid: [
    { code: "// Counts items.\nconst count = 1;", errors: [error] },
    { code: "const count = 1; // Counts items.", errors: [error] },
    { code: "const value = /* explains the value */ 1;", errors: [error] },
    { code: "const value = /** Explains the value. */ 1;", errors: [error] },
    { code: "/** Explains the call. */\nrun();", errors: [error] },
    { code: "/** Detached. */\n\nconst count = 1;", errors: [error] },
    { code: "/** Detached. */\n/** Attached. */\nconst count = 1;", errors: [error] },
    { code: "/** Text at end of file. */", errors: [error] },
    { code: "// SAFETY:   \nconst value = input as User;", errors: [error] },
    { code: "// Discuss @ts-expect-error here.\nconst count = 1;", errors: [error] },
  ],
});
