import { TimeZone } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { PairingGate } from "./display-pairing.ts";
import { DisplayId } from "./displays.ts";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

const proof = {
  id: DisplayId,
  linkId: DisplayId,
  token: Schema.Redacted(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))),
};

const revision = Schema.NullOr(DisplayId);

const publicKey = Schema.String.check(Schema.isPattern(/^B[A-Za-z0-9_-]{86}$/u));

/** Only known browser push services can receive outbound requests. */
export const PushEndpoint = Schema.String.check(
  Schema.isBetweenLength(1, 2048),
  Schema.isPattern(
    /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/|web\.push\.apple\.com\/)[a-zA-Z0-9_:/=-]+$/u,
  ),
);

/** Browser credentials are write-only. Never put them in a URL or a response. */
export const PushCredentials = Schema.Struct({
  endpoint: PushEndpoint,
  p256dh: publicKey,
  auth: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/u)),
});

/** A revision identifies the registration the user actually reviewed. */
export const PushStatus = Schema.Struct({
  publicKey: Schema.NullOr(publicKey),
  revision,
  active: Schema.Boolean,
});

const errors = [
  Conflict.pipe(HttpApiSchema.status(409)),
  DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
] as const;

/** Only a paired browser can manage its own Web Push credentials. */
export class WebPushGroup extends HttpApiGroup.make("webPush")
  .add(
    HttpApiEndpoint.post("status", "/api/web-push/status", {
      payload: Schema.Struct({ ...proof, timeZone: TimeZone }),
      success: PushStatus,
      error: errors,
    }),
    HttpApiEndpoint.post("subscribe", "/api/web-push/subscribe", {
      payload: Schema.Struct({
        ...proof,
        revision,
        timeZone: TimeZone,
        publicKey,
        subscription: Schema.Redacted(PushCredentials),
      }),
      success: PushStatus,
      error: errors,
    }),
    HttpApiEndpoint.post("disable", "/api/web-push/disable", {
      payload: Schema.Struct({ ...proof, revision: DisplayId }),
      success: PushStatus,
      error: errors,
    }),
    HttpApiEndpoint.post("test", "/api/web-push/test", {
      payload: Schema.Struct({ ...proof, revision: DisplayId }),
      success: Schema.Struct({
        result: Schema.Literals(["accepted", "expired", "limited", "failed"]),
      }),
      error: errors,
    }),
  )
  .middleware(PairingGate)
  .annotateEndpoints(HttpApi.PayloadParseOptions, {
    onExcessProperty: "error",
    reportInput: false,
  }) {}
