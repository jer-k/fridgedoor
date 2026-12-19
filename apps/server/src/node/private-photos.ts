import { Config, ConfigProvider, Effect, Layer, Option } from "effect";
import { DemoDataEnabled } from "../demo-data.ts";
import { PrivatePhotosAllowed } from "../displays/private-photos.ts";

const enabled = Config.String("FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED").pipe(
  Config.withDefault("false"),
);

const nodeEnv = Config.String("NODE_ENV").pipe(Config.withDefault(""));

const exclusions = Config.option(
  Config.String("CI").pipe(
    Config.orElse(() => Config.String("VITEST")),
    Config.orElse(() => Config.String("TEST_WORKER_INDEX")),
    Config.orElse(() => Config.String("PLAYWRIGHT_TEST_BASE_URL")),
    Config.orElse(() => Config.String("E2E_SUITE")),
    Config.orElse(() => Config.String("TEST_DATABASE_URL")),
  ),
);

export const nodePrivatePhotos = (env?: Record<string, string>) =>
  Layer.effect(
    PrivatePhotosAllowed,
    Effect.gen(function* () {
      return (
        (yield* enabled) === "true" &&
        (yield* DemoDataEnabled.pipe(Config.withDefault("false"))) === "false" &&
        (yield* nodeEnv) !== "test" &&
        Option.isNone(yield* exclusions)
      );
    }).pipe(Effect.orElseSucceed(() => false)),
  ).pipe(
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromEnv({ env, preserveEmptyStrings: true })),
    ),
  );
