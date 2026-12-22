import { Effect, Redacted } from "effect";

/** The deployment environment must distinguish missing variables from explicitly empty ones. */
export function adminBindings(
  env: Readonly<Record<string, string | undefined>>,
  stage: "test" | "preview" | "install",
) {
  if (stage === "test") return Effect.succeed({ FRIDGEDOOR_ADMIN_DEMO: "true" });

  const email = env["FRIDGEDOOR_ADMIN_EMAIL"];
  const password = env["FRIDGEDOOR_ADMIN_PASSWORD"];

  if (email === undefined && password === undefined) return Effect.succeed({});

  if (stage === "preview")
    return Effect.die("Remove administrator credentials before deploying a public Preview.");

  if (!email?.trim() || !password?.trim())
    return Effect.die("Supply both administrator credentials or unset both.");

  return Effect.succeed({
    FRIDGEDOOR_ADMIN_EMAIL: Redacted.make(email),
    FRIDGEDOOR_ADMIN_PASSWORD: Redacted.make(password),
  });
}
