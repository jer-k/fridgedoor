import { assert, describe, it } from "@effect/vitest";
import { Config, ConfigProvider, Effect, Exit, Redacted } from "effect";
import { adminBindings, workerConfig } from "../../src/cloudflare/admin-bindings.ts";

const credentials = {
  FRIDGEDOOR_ADMIN_EMAIL: "admin@example.test",
  FRIDGEDOOR_ADMIN_PASSWORD: "synthetic",
};

const sources = (env: Record<string, string>, file = "") =>
  workerConfig(
    ConfigProvider.orElse(
      ConfigProvider.fromEnvRecord(env, { preserveEmptyStrings: true }),
      ConfigProvider.fromDotEnvContents(file, { preserveEmptyStrings: true }),
    ),
  );

const bindings = (
  stage: Parameters<typeof adminBindings>[0],
  provider: ConfigProvider.ConfigProvider,
) => adminBindings(stage).pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider));

describe("Administrator Worker bindings", () => {
  it.effect("keeps public and E2E Workers uncredentialed and local credentials redacted", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* bindings("public", sources({ FRIDGEDOOR_ADMIN_DEMO: "true" })), {});
      assert.deepEqual(yield* bindings("test", sources(credentials)), {
        FRIDGEDOOR_ADMIN_DEMO: "true",
      });
      const local = yield* bindings("local", sources(credentials));
      assert.deepEqual(Object.keys(local), Object.keys(credentials));
      assert.isTrue(Object.values(local).every(Redacted.isRedacted));
      assert.notInclude(JSON.stringify(local), credentials.FRIDGEDOOR_ADMIN_PASSWORD);
      assert.isTrue(Exit.isFailure(yield* Effect.exit(bindings("public", sources(credentials)))));
    }),
  );

  it.effect("rejects partial and blank credentials from either source, even in demo mode", () =>
    Effect.gen(function* () {
      for (const provider of [
        sources({ FRIDGEDOOR_ADMIN_EMAIL: "" }),
        sources({ FRIDGEDOOR_ADMIN_PASSWORD: "synthetic" }),
        sources({ ...credentials, FRIDGEDOOR_ADMIN_PASSWORD: "  " }),
        sources({ FRIDGEDOOR_ADMIN_DEMO: "true" }, "FRIDGEDOOR_ADMIN_EMAIL="),
        sources({}, "FRIDGEDOOR_ADMIN_PASSWORD=synthetic"),
        sources(
          { FRIDGEDOOR_ADMIN_PASSWORD: "" },
          "FRIDGEDOOR_ADMIN_EMAIL=admin@example.test\nFRIDGEDOOR_ADMIN_PASSWORD=synthetic",
        ),
      ]) {
        for (const stage of ["local", "public"] as const) {
          assert.isTrue(Exit.isFailure(yield* Effect.exit(bindings(stage, provider))));
        }
      }
    }),
  );

  it.effect("still treats blank optional workflow variables as unset", () =>
    Effect.gen(function* () {
      const store = yield* Config.String("FRIDGEDOOR_STORE").pipe(
        Config.withDefault("do-sqlite"),
        Effect.provideService(ConfigProvider.ConfigProvider, sources({ FRIDGEDOOR_STORE: "" })),
      );

      assert.strictEqual(store, "do-sqlite");
    }),
  );
});
