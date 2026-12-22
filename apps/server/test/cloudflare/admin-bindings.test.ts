import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, Redacted } from "effect";
import { adminBindings } from "../../src/cloudflare/admin-bindings.ts";

const credentials = {
  FRIDGEDOOR_ADMIN_EMAIL: "admin@example.test",
  FRIDGEDOOR_ADMIN_PASSWORD: "synthetic",
};

describe("Administrator Worker bindings", () => {
  it.effect("leaves demos uncredentialed and binds both secrets on private installs", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* adminBindings({}, "preview"), {});
      assert.deepEqual(yield* adminBindings({ FRIDGEDOOR_ADMIN_DEMO: "true" }, "install"), {});
      assert.deepEqual(yield* adminBindings(credentials, "test"), {
        FRIDGEDOOR_ADMIN_DEMO: "true",
      });
      const bindings = yield* adminBindings(credentials, "install");
      assert.deepEqual(Object.keys(bindings), Object.keys(credentials));
      assert.isTrue(Object.values(bindings).every(Redacted.isRedacted));
      assert.notInclude(JSON.stringify(bindings), credentials.FRIDGEDOOR_ADMIN_PASSWORD);
    }),
  );

  it.effect("stops on partial or blank values and never sends credentials to a Preview", () =>
    Effect.gen(function* () {
      for (const env of [
        { FRIDGEDOOR_ADMIN_EMAIL: "" },
        { FRIDGEDOOR_ADMIN_PASSWORD: "synthetic" },
        { ...credentials, FRIDGEDOOR_ADMIN_PASSWORD: "  " },
      ]) {
        assert.isTrue(Exit.isFailure(yield* Effect.exit(adminBindings(env, "install"))));
      }

      assert.isTrue(Exit.isFailure(yield* Effect.exit(adminBindings(credentials, "preview"))));
    }),
  );
});
