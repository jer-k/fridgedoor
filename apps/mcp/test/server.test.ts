import { assert, it } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  GoogleAppointment,
  GoogleWriteUnconfirmed,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import { Effect, Layer } from "effect";
import { McpTest, Skill } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { readdir, readFile } from "node:fs/promises";
import { protocols, registrations, serverInfo } from "../src/server.ts";
import { skillFiles } from "../src/skill-files.ts";
import { exclusions, tools } from "../src/tools/index.ts";

it("covers every endpoint exactly once and uses unique snake_case names", () => {
  assert.include(serverInfo.instructions, "household_time_zone_get");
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
    assert.include(hints("rewards_redeem"), {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.include(hints("rewards_get_member"), { readOnlyHint: true, idempotentHint: true });
    assert.include(hints("members_list"), { readOnlyHint: true, destructiveHint: false });
    assert.include(hints("tasks_streaks"), {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    assert.include(hints("lists_add_items"), {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    assert.include(hints("dinners_review_week_groceries"), {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    assert.include(hints("dinners_commit_week_groceries"), {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    assert.include(hints("calendar_events_remove_local"), { destructiveHint: true });

    for (const name of ["google_event_create", "google_event_update", "google_event_delete"]) {
      assert.include(hints(name), {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
        idempotentHint: name === "google_event_create",
      });
    }

    assert.include(hints("calendars_delete"), { destructiveHint: true });
    assert.include(hints("displays_set_today_layout"), {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    });
    assert.include(hints("displays_get_appearance"), { readOnlyHint: true, openWorldHint: false });
    assert.include(hints("displays_set_appearance"), {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.include(hints("displays_get_screensaver"), {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.include(hints("displays_get_screensaver_capability"), {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.include(hints("displays_set_screensaver"), {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });

    for (const name of [
      "departure_preparation_set_completion",
      "tasks_reorder",
      "tasks_complete",
      "task_recognition_set",
      "lists_assign_item_aisle",
    ]) {
      assert.include(hints(name), { destructiveHint: true }, name);
    }

    assert.include(hints("announcements_list"), { readOnlyHint: true, destructiveHint: false });

    for (const [name, destructive] of [
      ["create", false],
      ["update", true],
      ["set_pinned", false],
      ["delete", true],
    ] as const) {
      assert.include(hints(`announcements_${name}`), {
        readOnlyHint: false,
        destructiveHint: destructive,
        idempotentHint: true,
      });
    }

    assert.include(hints("weather_get"), { readOnlyHint: true, openWorldHint: true });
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
    assert.deepInclude(result.structuredContent, { code: "HttpClientError" });
    assert.notInclude(JSON.stringify(result), "private transport diagnostic");
  }),
);

it.effect(
  "keeps the original Google request ID in the retry instructions after a lost response",
  () =>
    Effect.gen(function* () {
      const [DateValue] = GoogleAppointment.fields.start.members;

      const lost: typeof fetch = () =>
        Promise.resolve(Response.json(new GoogleWriteUnconfirmed(), { status: 502 }));

      const layer = registrations("https://household.example").pipe(
        Layer.provide(FetchHttpClient.layer),
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, lost)),
      );

      const client = yield* McpTest.makeClient(layer, { protocols });

      const result = yield* client.callTool({
        name: "google_event_create",
        arguments: {
          calendarId: "pottery",
          linkId: "reviewed",
          requestId: "7698ab0d-d568-47f8-9c83-92212ec6caa1",
          event: {
            title: "Studio",
            start: DateValue.make({ value: "2026-03-08" }),
            end: DateValue.make({ value: "2026-03-09" }),
          },
        },
      });

      assert.isTrue(result.isError);
      assert.deepInclude(result.structuredContent, { code: "GoogleWriteUnconfirmed" });
      assert.include(JSON.stringify(result.content), "original requestId");
    }),
);

it.effect("withholds provider diagnostics that might contain a feed URL", () =>
  Effect.gen(function* () {
    const secret = "https://feed.example/?token=private-token";

    const feedFailure: typeof fetch = () =>
      Promise.resolve(
        Response.json(new SubscriptionFeedError({ message: `Unable to fetch ${secret}` }), {
          status: 422,
        }),
      );

    const layer = registrations("https://household.example").pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, feedFailure)),
    );

    const client = yield* McpTest.makeClient(layer, { protocols });

    const result = yield* client.callTool({
      name: "calendars_refresh",
      arguments: { calendarId: "feed" },
    });

    assert.isTrue(result.isError);
    assert.deepInclude(result.structuredContent, { code: "SubscriptionFeedError" });
    assert.notInclude(JSON.stringify(result), secret);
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

it.effect("requests a provider refresh before reviewing a Google mutation conflict", () =>
  Effect.gen(function* () {
    const [DateValue] = GoogleAppointment.fields.start.members;

    const stale: typeof fetch = () =>
      Promise.resolve(Response.json(new Conflict({ id: "practice" }), { status: 409 }));

    const layer = registrations("https://household.example").pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, stale)),
    );

    const client = yield* McpTest.makeClient(layer, { protocols });

    for (const name of ["google_event_update", "google_event_delete"]) {
      const result = yield* client.callTool({
        name,
        arguments: {
          calendarId: "workshop",
          uid: "practice",
          linkId: "reviewed",
          version: "old",
          scope: "this",
          recurrenceId: "2026-03-08",
          ...(name === "google_event_update" && {
            event: {
              title: "Studio",
              start: DateValue.make({ value: "2026-03-08" }),
              end: DateValue.make({ value: "2026-03-09" }),
            },
          }),
        },
      });

      assert.isTrue(result.isError);
      assert.deepInclude(result.structuredContent, { code: "Conflict" });
      assert.include(JSON.stringify(result.content), "calendars_refresh");
    }
  }),
);
