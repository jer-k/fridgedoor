import { assert, it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiEndpoint, HttpApiSchema } from "effect/http-api";
import { HouseholdApi } from "../src/api-client.ts";
import { endpointTool } from "../src/endpoint-tool.ts";

const testClient = HouseholdApi.layer("https://unused.example").pipe(
  Layer.provide(FetchHttpClient.layer),
);

it.effect("flattens params, decoded query values and JSON payload into a tool object", () =>
  Effect.gen(function* () {
    const endpoint = HttpApiEndpoint.put("example", "/example/:id", {
      params: { id: Schema.String },
      query: {
        flag: Schema.Boolean,
        guard: Schema.optionalKey(Schema.fromJsonString(Schema.Struct({ sequence: Schema.Int }))),
      },
      payload: Schema.Struct({ count: Schema.Int }),
      success: Schema.Array(Schema.String),
    });

    const { tool, handler } = endpointTool(
      endpoint,
      "example_set",
      { description: "Set an example.", output: "items" },
      (_, request) => {
        assert.deepEqual(request, {
          params: { id: "demo" },
          query: { flag: true, guard: { sequence: 2 } },
          payload: { count: 3 },
        });

        return Effect.succeed(["saved"]);
      },
    );

    const input = yield* Schema.decodeEffect(tool.parametersSchema)({
      id: "demo",
      flag: true,
      guard: { sequence: 2 },
      count: 3,
    });

    assert.deepEqual(yield* handler(yield* HouseholdApi)(input), { items: ["saved"] });
  }).pipe(Effect.provide(testClient)),
);

it.effect(
  "nests a colliding payload and derives an acknowledgement for a no-content response",
  () =>
    Effect.gen(function* () {
      const endpoint = HttpApiEndpoint.put("example", "/example/:id", {
        params: { id: Schema.String },
        payload: Schema.Struct({ id: Schema.String }),
        success: HttpApiSchema.NoContent,
      });

      const args = { id: "old", replacement: { id: "new" } };

      assert.throws(
        () =>
          endpointTool(endpoint, "example_set", { description: "Set example." }, () => Effect.void),
        /Overlapping input field id/,
      );

      const { handler } = endpointTool(
        endpoint,
        "example_set",
        { description: "Set example.", payloadField: "replacement" },
        (_, request) => {
          assert.deepEqual(request, { params: { id: "old" }, payload: { id: "new" } });

          return Effect.void;
        },
      );

      assert.deepEqual(yield* handler(yield* HouseholdApi)(args), { ok: true });
    }).pipe(Effect.provide(testClient)),
);
