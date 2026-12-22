import { Config, ConfigProvider, Effect, Option, Redacted } from "effect";

const emailKey = "FRIDGEDOOR_ADMIN_EMAIL";

const passwordKey = "FRIDGEDOOR_ADMIN_PASSWORD";

/** Keep explicit blanks for credentials. Other blank workflow variables still mean unset. */
export const workerConfig = (source: ConfigProvider.ConfigProvider) =>
  ConfigProvider.make((path) =>
    source
      .load(path)
      .pipe(
        Effect.map((node) =>
          node?._tag === "Value" &&
          node.value === "" &&
          path[0] !== emailKey &&
          path[0] !== passwordKey
            ? undefined
            : node,
        ),
      ),
  );

export const adminBindings = (stage: "test" | "public" | "local") =>
  Effect.gen(function* () {
    if (stage === "test") return { FRIDGEDOOR_ADMIN_DEMO: "true" };

    const email = yield* Config.option(Config.Redacted(emailKey));
    const password = yield* Config.option(Config.Redacted(passwordKey));

    if (Option.isNone(email) && Option.isNone(password)) return {};

    if (stage === "public")
      return yield* Effect.die(
        "Remove administrator credentials before deploying a public Worker.",
      );

    if (
      Option.isNone(email) ||
      Option.isNone(password) ||
      !Redacted.value(email.value).trim() ||
      !Redacted.value(password.value).trim()
    )
      return yield* Effect.die("Supply both administrator credentials or unset both.");

    return { FRIDGEDOOR_ADMIN_EMAIL: email.value, FRIDGEDOOR_ADMIN_PASSWORD: password.value };
  });
