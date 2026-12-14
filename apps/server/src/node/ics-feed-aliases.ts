import { normalizeIcsFeedUrl } from "@fridgedoor/calendar/sync";
import { IcsFeedAlias } from "@fridgedoor/domain/ics-feed-aliases";
import { Config, Effect, Layer, Option, Redacted, Schema } from "effect";
import { DemoDataEnabled } from "../demo-data.ts";
import { IcsFeedAliases } from "../feeds/ics-feed-aliases.ts";

const enabled = Config.String("FRIDGEDOOR_PRIVATE_ICS_ALIASES_ENABLED").pipe(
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

const secretToken = Schema.RedactedFromValue(
  Schema.String.check(Schema.isPattern(/^[!-~]{1,256}$/u)),
);

const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        ...IcsFeedAlias.fields,
        url: Schema.String.check(Schema.isNonEmpty()),
        secretTokens: Schema.optionalKey(Schema.Array(secretToken).check(Schema.isMaxLength(16))),
      }),
    ).check(Schema.isMaxLength(100)),
  ),
  { onExcessProperty: "error" },
);

const invalid = "Private ICS feed aliases were disabled because their configuration is invalid";

export const NodeIcsFeedAliases = Layer.effect(
  IcsFeedAliases,
  Effect.gen(function* () {
    if (
      (yield* enabled) !== "true" ||
      (yield* DemoDataEnabled.pipe(Config.withDefault("false"))) === "true" ||
      (yield* nodeEnv) === "test" ||
      Option.isSome(yield* exclusions)
    ) {
      return new Map();
    }

    const secret = yield* Config.Redacted("FRIDGEDOOR_PRIVATE_ICS_ALIASES");
    const aliases = yield* decode(Redacted.value(secret));

    if (new Set(aliases.map(({ id }) => id)).size !== aliases.length) {
      return yield* Effect.fail(invalid);
    }

    const pairs = yield* Effect.forEach(aliases, ({ id, label, url, secretTokens = [] }) =>
      normalizeIcsFeedUrl(url).pipe(
        Effect.map(
          (normalized) =>
            [id, { id, label, url: Redacted.make(normalized), secretTokens }] as const,
        ),
      ),
    );

    return new Map(pairs);
  }).pipe(
    Effect.catch(() => Effect.logWarning(invalid).pipe(Effect.as(new Map()))),
    Effect.withTracerEnabled(false),
  ),
);
