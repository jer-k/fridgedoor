import { Config, Effect, Layer, Option, Redacted } from "effect";
import { createECDH } from "node:crypto";
import { sendNotification, WebPushError } from "web-push";
import { DemoDataEnabled } from "../demo-data.ts";
import { PushProvider, type Sender } from "../push/provider.ts";

export const configurePush = Effect.gen(function* () {
  const demo = yield* DemoDataEnabled.pipe(Config.withDefault("false"));
  const ci = yield* Config.option(Config.String("CI"));
  const environment = yield* Config.option(Config.String("NODE_ENV"));

  if (demo === "true" || Option.isSome(ci) || Option.getOrUndefined(environment) === "test")
    return null;

  const secret = yield* Config.option(Config.Redacted("FRIDGEDOOR_VAPID_PRIVATE_KEY"));
  const contact = yield* Config.option(Config.String("FRIDGEDOOR_VAPID_SUBJECT"));

  if (Option.isNone(secret) && Option.isNone(contact)) return null;

  if (
    Option.isNone(secret) ||
    Option.isNone(contact) ||
    !/^mailto:[^@\s]+@[^@\s]+$/u.test(contact.value)
  )
    return yield* Effect.fail(
      "Set both FRIDGEDOOR_VAPID_PRIVATE_KEY and a mailto: FRIDGEDOOR_VAPID_SUBJECT",
    );

  const privateKey = Redacted.value(secret.value);

  const publicKey = yield* Effect.try({
    try: () => {
      const key = createECDH("prime256v1");
      key.setPrivateKey(Buffer.from(privateKey, "base64url"));

      return key.getPublicKey().toString("base64url");
    },
    catch: () => "Invalid Web Push private key",
  });

  if (!/^[A-Za-z0-9_-]{43}$/u.test(privateKey))
    return yield* Effect.fail("Invalid Web Push private key");

  const sender: Sender = {
    publicKey,
    nextPoll: Effect.sleep("30 seconds"),
    send: ({ endpoint, p256dh, auth }, kind, ttl) =>
      Effect.tryPromise(() =>
        sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify({ kind }), {
          vapidDetails: { subject: contact.value, publicKey, privateKey },
          TTL: ttl,
          timeout: 5000,
          topic: kind,
        }),
      ).pipe(
        Effect.timeout("8 seconds"),
        Effect.match({
          onSuccess: () => "accepted" as const,
          onFailure: (error) =>
            "cause" in error &&
            error.cause instanceof WebPushError &&
            [404, 410].includes(error.cause.statusCode)
              ? ("expired" as const)
              : ("failed" as const),
        }),
        Effect.withTracerEnabled(false),
      ),
  };

  return sender;
});

export const NodePushProvider = Layer.effect(PushProvider, configurePush);
