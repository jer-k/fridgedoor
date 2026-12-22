import { PairingGate } from "@fridgedoor/domain/display-pairing";
import {
  AdminForbidden,
  AdminGate,
  AdminRequired,
  type AdminAccess,
} from "@fridgedoor/domain/admin";
import { Config, Context, Effect, Layer, Option, Redacted } from "effect";
import { Digest, Mac } from "effect/crypto";
import { HttpEffect, HttpServerRequest, HttpServerResponse, type Headers } from "effect/http";

const fixed = (mode: AdminAccess["mode"]) => ({
  mode,
  accepts: (_email: string, _password: Redacted.Redacted<string>) => Effect.succeed(false),
});

const configure = Effect.gen(function* () {
  const email = yield* Config.option(Config.Redacted("FRIDGEDOOR_ADMIN_EMAIL"));
  const password = yield* Config.option(Config.Redacted("FRIDGEDOOR_ADMIN_PASSWORD"));

  if (Option.isNone(email) && Option.isNone(password)) {
    const demo = yield* Config.Literals(["true", "false"], "FRIDGEDOOR_ADMIN_DEMO").pipe(
      Config.withDefault("false"),
    );

    return fixed(demo === "true" ? "demo" : "disabled");
  }

  if (Option.isNone(email) || Option.isNone(password)) return fixed("misconfigured");

  const address = Redacted.value(email.value);

  if (!/^[^\s:@]+@[^\s:@]+$/u.test(address) || Redacted.value(password.value).trim() === "")
    return fixed("misconfigured");

  const digest = yield* Digest.Digest;

  const encode = (user: string, secret: Redacted.Redacted<string>) =>
    digest.digest(Digest.sha256, new TextEncoder().encode(`${user}:${Redacted.value(secret)}`));

  const expected = yield* encode(address, password.value);

  return {
    mode: "protected" as const,
    accepts: (user: string, secret: Redacted.Redacted<string>) =>
      Effect.map(encode(user, secret), (actual) => Mac.timingSafeEqual(expected, actual)),
  };
}).pipe(Effect.orElseSucceed(() => fixed("misconfigured")));

export class AdminConfiguration extends Context.Service<
  AdminConfiguration,
  Effect.Success<typeof configure>
>()("@fridgedoor/server/AdminConfiguration") {
  static readonly layer = Layer.effect(this, configure).pipe(Layer.provide(Digest.layerWebCrypto));
}

const deliberateWrite = (headers: Headers.Headers) => {
  const site = headers["sec-fetch-site"];
  const origin = headers["origin"];
  const host = headers["host"];

  return (
    headers["x-fridgedoor-admin"] === "1" &&
    (site === undefined || site === "same-origin") &&
    (origin === undefined || origin === `https://${host}` || origin === `http://${host}`)
  );
};

export const AdminGateLive = Layer.effect(
  AdminGate,
  Effect.map(AdminConfiguration, (config) =>
    AdminGate.of({
      basic: (response, { credential, group, endpoint }) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;

          const administration =
            group.identifier === "admin" || group.identifier === "namedDisplays";

          const write = endpoint.method !== "GET";

          yield* HttpEffect.appendPreResponseHandler((_request, resolved) =>
            Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
          );

          if (!administration && (config.mode === "disabled" || config.mode === "demo"))
            return yield* response;

          if (config.mode === "disabled" || config.mode === "misconfigured")
            return yield* new AdminForbidden();

          if (
            config.mode === "protected" &&
            !(yield* config.accepts(credential.username, credential.password))
          ) {
            if (!write && group.identifier === "admin")
              yield* HttpEffect.appendPreResponseHandler((_request, resolved) =>
                Effect.succeed(
                  HttpServerResponse.setHeader(
                    resolved,
                    "www-authenticate",
                    'Basic realm="Fridgedoor admin", charset="UTF-8"',
                  ),
                ),
              );

            return yield* new AdminRequired();
          }

          if (write && !deliberateWrite(request.headers)) return yield* new AdminForbidden();

          return yield* response;
        }),
    }),
  ),
);

export const PairingGateLive = Layer.effect(
  PairingGate,
  Effect.map(AdminConfiguration, ({ mode }) =>
    PairingGate.of((response) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;

        yield* HttpEffect.appendPreResponseHandler((_request, resolved) =>
          Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
        );

        if ((mode !== "protected" && mode !== "demo") || !deliberateWrite(request.headers))
          return yield* new AdminForbidden();

        return yield* response;
      }),
    ),
  ),
);
