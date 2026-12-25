import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from "effect/http-api";
import { AdminForbidden, AdminGate } from "./admin.ts";
import { PairingGate } from "./display-pairing.ts";
import { DisplayId, DisplayVersion } from "./displays.ts";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

/** Server resource and active display link identifiers are random v4 UUIDs. */
const id = DisplayId;

const name = Schema.Trimmed.check(Schema.isBetweenLength(1, 64), Schema.isPattern(/^[^\p{Cc}]+$/u));

const secret = Schema.Redacted(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)));

const code = Schema.Redacted(Schema.String.check(Schema.isBetweenLength(1, 32)));

const jpeg = Schema.Redacted(Schema.String.check(Schema.isBetweenLength(4, 1_398_104)));

const revision = DisplayVersion;

const album = { albumId: id };

const photo = { photoId: id };

const grant = { grantId: id };

const link = { linkId: id };

const pairing = { id, token: secret, ...link };

const credentials = { ...pairing, key: secret };

const playback = { ...credentials, ...grant };

const media = Schema.Struct({ jpeg });

/** Protected administrator snapshot with album membership and active grants. */
export const PhotoLibrary = Schema.Struct({
  revision,
  photos: Schema.Array(id),
  albums: Schema.Array(
    Schema.Struct({ id, name, shuffle: Schema.Boolean, photos: Schema.Array(id) }),
  ),
  grants: Schema.Array(
    Schema.Struct({
      ...album,
      ...link,
      ...grant,
      state: Schema.Literals(["pending", "accepted", "expired"]),
    }),
  ),
});

/** Metadata for the protected administrator, without any photo bytes or proofs. */
export type PhotoLibrary = typeof PhotoLibrary.Type;

/** Album and membership changes require the last reviewed revision. */
export const PhotoChange = Schema.Union([
  Schema.Struct({ action: Schema.Literal("create"), name }),
  Schema.Struct({ action: Schema.Literal("edit"), ...album, name, shuffle: Schema.Boolean }),
  Schema.Struct({ action: Schema.Literal("deleteAlbum"), ...album }),
  Schema.Struct({ action: Schema.Literal("deletePhoto"), ...photo }),
  Schema.Struct({ action: Schema.Literals(["add", "remove"]), ...album, ...photo }),
  Schema.Struct({ action: Schema.Literal("assign"), ...album, ...link }),
  Schema.Struct({ action: Schema.Literal("revoke"), ...grant }),
]);

/** A single reviewed change. A new assignment always invalidates any earlier grant. */
export type PhotoChange = typeof PhotoChange.Type;

/** An immutable upload attempt based on the last reviewed library revision. */
export const PhotoUpload = Schema.Struct({ revision, ...album, jpeg });

/** Manifest for one locally accepted wall. Photos are listed in membership order. */
export const WallAlbum = Schema.Struct({
  ...grant,
  revision,
  name,
  shuffle: Schema.Boolean,
  photos: Schema.Array(id),
});

/** Invalid or over-capacity input. No decoder detail is returned. */
export class PhotoRejected extends Schema.TaggedError<
  PhotoRejected,
  { readonly brand: unique symbol }
>()("PhotoRejected", {
  reason: Schema.Literals(["image", "capacity", "busy"]),
}) {}

const forbidden = AdminForbidden.pipe(HttpApiSchema.status(403));

const errors = [
  forbidden,
  Conflict.pipe(HttpApiSchema.status(409)),
  DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
  PhotoRejected.pipe(HttpApiSchema.status(422)),
];

const strict = { onExcessProperty: "error", reportInput: false } as const;

/** The opt-in private Node service enforces request limits before decoding. */
export class PhotoGate extends HttpApiMiddleware.Service<PhotoGate>()("fridgedoor/PhotoGate", {
  error: forbidden,
}) {}

/** Only the authenticated administrator can browse or change the private library. */
export class PhotoLibraryGroup extends HttpApiGroup.make("photoLibrary")
  .add(
    HttpApiEndpoint.post("library", "/api/admin/photos/library", {
      payload: Schema.Struct({}),
      success: PhotoLibrary,
      error: errors,
    }),
    HttpApiEndpoint.post("change", "/api/admin/photos/change", {
      payload: Schema.Struct({ revision, change: PhotoChange }),
      success: Schema.Struct({ revision, code: Schema.NullOr(code) }),
      error: errors,
    }),
    HttpApiEndpoint.post("upload", "/api/admin/photos/upload", {
      payload: PhotoUpload,
      success: Schema.Struct({ revision }),
      error: errors,
    }),
    HttpApiEndpoint.post("thumbnail", "/api/admin/photos/thumbnail", {
      payload: Schema.Struct(photo),
      success: media,
      error: errors,
    }),
  )
  .middleware(AdminGate)
  .middleware(PhotoGate)
  .annotateEndpoints(HttpApi.PayloadParseOptions, strict) {}

/** The display holds its own keys. These requests never use admin authentication. */
export class WallPhotosGroup extends HttpApiGroup.make("wallPhotos")
  .add(
    HttpApiEndpoint.post("offer", "/api/wall-photos/offer", {
      payload: Schema.Struct({ ...pairing, key: Schema.NullOr(secret) }),
      success: Schema.NullOr(
        Schema.Struct({ ...grant, requiresCode: Schema.Boolean, name: Schema.NullOr(name) }),
      ),
      error: errors,
    }),
    HttpApiEndpoint.post("accept", "/api/wall-photos/accept", {
      payload: Schema.Struct({ ...playback, code: Schema.NullOr(code) }),
      success: Schema.Struct(grant),
      error: errors,
    }),
    HttpApiEndpoint.post("album", "/api/wall-photos/album", {
      payload: Schema.Struct(playback),
      success: WallAlbum,
      error: errors,
    }),
    HttpApiEndpoint.post("slide", "/api/wall-photos/slide", {
      payload: Schema.Struct({ ...playback, ...photo, revision }),
      success: media,
      error: errors,
    }),
    HttpApiEndpoint.post("stop", "/api/wall-photos/stop", {
      payload: Schema.Struct(playback),
      error: errors,
    }),
  )
  .middleware(PairingGate)
  .middleware(PhotoGate)
  .annotateEndpoints(HttpApi.PayloadParseOptions, strict) {}
