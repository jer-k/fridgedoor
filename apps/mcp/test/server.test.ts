import { assert, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect, Layer } from "effect";
import { McpTest, Skill } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { readdir, readFile } from "node:fs/promises";
import { protocols, registrations } from "../src/server.ts";
import { skillFiles } from "../src/skill-files.ts";
import { exclusions, tools } from "../src/tools/index.ts";

it("covers every endpoint exactly once and uses unique snake_case names", () => {
  const identifiers = tools.map(({ group, id }) => `${group}.${id}`);

  const available = Object.values(FridgedoorApi.groups).flatMap(({ identifier, endpoints }) =>
    Object.keys(endpoints).map((id) => `${identifier}.${id}`),
  );

  assert.sameMembers([...identifiers, ...Object.keys(exclusions)], available);
  assert.equal(new Set(identifiers).size, identifiers.length);
  assert.equal(new Set(tools.map(({ tool }) => tool.name)).size, tools.length);

  for (const { tool } of tools) {
    assert.match(tool.name, /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/);
    assert.isAtMost(tool.name.length, 64);
  }
});

const failingFetch: typeof fetch = () => Promise.reject(new Error("private transport diagnostic"));

const registry = registrations("https://unreachable.example").pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provide(Layer.succeed(FetchHttpClient.Fetch, failingFetch)),
);

it.effect("publishes object schemas and MCP annotations for the registered tools", () =>
  Effect.gen(function* () {
    const client = yield* McpTest.makeClient(registry, { protocols });
    const { tools: listed } = yield* client.listTools();
    assert.sameMembers(
      listed.map(({ name }) => name),
      tools.map(({ tool }) => tool.name),
    );

    for (const descriptor of listed) {
      assert.equal(descriptor.inputSchema.type, "object", descriptor.name);
      assert.equal(descriptor.outputSchema?.["type"], "object", descriptor.name);
      assert.isBoolean(descriptor.annotations?.readOnlyHint);
      assert.isBoolean(descriptor.annotations?.destructiveHint);
      assert.isBoolean(descriptor.annotations?.idempotentHint);
      assert.isBoolean(descriptor.annotations?.openWorldHint);
      assert.isString(descriptor.title);
    }

    const hints = (name: string) => listed.find((tool) => tool.name === name)?.annotations;
    assert.include(hints("members_list"), { readOnlyHint: true, destructiveHint: false });
    assert.include(hints("lists_add_items"), {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    assert.include(hints("calendar_events_remove_local"), { destructiveHint: true });
    assert.include(hints("calendars_delete"), { destructiveHint: true });
    assert.include(hints("caldav_calendars_list"), { readOnlyHint: true, openWorldHint: true });
  }),
);

it.effect("returns a scrubbed MCP tool error on HTTP transport failure", () =>
  Effect.gen(function* () {
    const client = yield* McpTest.makeClient(registry, { protocols });
    const result = yield* client.callTool({ name: "members_list" });
    assert.isTrue(result.isError);
    assert.match(
      JSON.stringify(result.content),
      /HttpClientError: The household API request failed/,
    );
    assert.notInclude(JSON.stringify(result.content), "private transport diagnostic");
  }),
);

it.effect("embeds valid SKILL.md files that reference actual tools", () =>
  Effect.gen(function* () {
    const root = new URL("../skills/", import.meta.url);
    assert.sameMembers(yield* Effect.promise(() => readdir(root)), Object.keys(skillFiles));
    const names = new Set(tools.map(({ tool }) => tool.name));

    for (const [name, markdown] of Object.entries(skillFiles)) {
      assert.equal(
        yield* Effect.promise(() => readFile(new URL(`${name}/SKILL.md`, root), "utf8")),
        markdown,
      );
      const skill = yield* Skill.fromFiles({ "SKILL.md": markdown });
      assert.equal(skill.frontmatter.name, name);

      for (const match of markdown.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) {
        assert.isTrue(names.has(match[1] ?? ""), match[0]);
      }
    }
  }),
);
