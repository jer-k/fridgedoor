import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from "effect/http-api";
import { AdminForbidden, AdminGate } from "./admin.ts";
import { DisplayId, DisplayPreferences, DisplayVersion, DisplayWrite } from "./displays.ts";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

/** Human-readable pairing alphabet without the ambiguous digits zero and one or letters I and O. */
export const pairingAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Name chosen by the administrator, independent of the browser identity. */
export const DisplayName = Schema.Trimmed.check(Schema.isBetweenLength(1, 64));

const proof = {
  id: DisplayId,
  token: Schema.Redacted(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))),
};

const approval = Schema.Struct({
  name: DisplayName,
  code: Schema.Redacted(Schema.String.check(Schema.isBetweenLength(1, 32))),
});

const link = { linkId: DisplayId, revision: DisplayVersion };

/** The public part of a link. Timestamps in milliseconds use the household server clock. */
export const NamedDisplay = Schema.Struct({
  ...link,
  name: DisplayName,
  lastSeen: Schema.Natural,
  preferences: DisplayPreferences,
});

/** A single display association and its current preferences. */
export type NamedDisplay = typeof NamedDisplay.Type;

/** Only the requesting browser receives its short-lived code. */
export const PairingChallenge = Schema.Struct({
  code: Schema.Redacted(Schema.String),
  expiresAt: Schema.Natural,
  remainingMs: Schema.Natural,
});

/** Status for the browser holding the matching proof. No secret is returned on reconnect. */
export const PairingStatus = Schema.Union([
  Schema.Struct({ state: Schema.Literal("unlinked") }),
  Schema.Struct({
    state: Schema.Literal("pending"),
    expiresAt: Schema.Natural,
    remainingMs: Schema.Natural,
  }),
  Schema.Struct({ state: Schema.Literal("linked"), linkId: DisplayId, name: DisplayName }),
]);

/** A status check also reports that this browser is present. */
export type PairingStatus = typeof PairingStatus.Type;

/** The installation's short-term pairing budget is exhausted. */
export class PairingLimited extends Schema.TaggedError<
  PairingLimited,
  { readonly brand: unique symbol }
>()("PairingLimited", {}) {}

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const limited = PairingLimited.pipe(HttpApiSchema.status(429));

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const strict = { onExcessProperty: "error", reportInput: false } as const;

/** Pairing is enabled only with administration and needs an intentional same-origin request. */
export class PairingGate extends HttpApiMiddleware.Service<PairingGate>()(
  "fridgedoor/PairingGate",
  {
    error: [AdminForbidden.pipe(HttpApiSchema.status(403))],
  },
) {}

/** Browser-only proof lives in the request body, never a path or query. */
export class DisplayPairingGroup extends HttpApiGroup.make("displayPairing")
  .add(
    HttpApiEndpoint.post("start", "/api/display-pairing/start", {
      payload: Schema.Struct({ ...proof, rotate: Schema.Boolean }),
      success: PairingChallenge,
      error: [conflict, limited, unavailable],
    }),
    HttpApiEndpoint.post("status", "/api/display-pairing/status", {
      payload: Schema.Struct(proof),
      success: PairingStatus,
      error: unavailable,
    }),
    HttpApiEndpoint.post("unlink", "/api/display-pairing/unlink", {
      payload: Schema.Struct({ ...proof, linkId: DisplayId }),
      error: [conflict, unavailable],
    }),
  )
  .middleware(PairingGate)
  .annotateEndpoints(HttpApi.PayloadParseOptions, strict) {}

/** Administrator association and configuration, separate from the browser proof. */
export class NamedDisplaysGroup extends HttpApiGroup.make("namedDisplays")
  .add(
    HttpApiEndpoint.get("list", "/api/admin/displays", {
      success: Schema.Array(NamedDisplay),
      error: unavailable,
    }),
    HttpApiEndpoint.post("approve", "/api/admin/displays/approve", {
      payload: approval,
      success: NamedDisplay,
      error: [conflict, limited, unavailable],
    }),
    HttpApiEndpoint.put("update", "/api/admin/displays", {
      payload: Schema.Struct({ ...link, name: DisplayName, preferences: DisplayWrite }),
      success: NamedDisplay,
      error: [conflict, unavailable],
    }),
    HttpApiEndpoint.post("unlink", "/api/admin/displays/unlink", {
      payload: Schema.Struct(link),
      error: [conflict, unavailable],
    }),
  )
  .middleware(AdminGate)
  .annotateEndpoints(HttpApi.PayloadParseOptions, strict) {}
