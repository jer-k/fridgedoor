import { AdminForbidden } from "@fridgedoor/domain/admin";
import { PhotoGate, type PhotoRejected } from "@fridgedoor/domain/photos";
import { ByteSize, Context, Effect, Layer, type Redacted } from "effect";
import {
  HttpEffect,
  HttpIncomingMessage,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { AdminConfiguration } from "../admin/access.ts";

interface Derivatives {
  readonly slide: string;
  readonly thumbnail: string;
}

/** Only the private Node entry point can install an image decoder. */
export const PhotoProcessor = Context.Reference<
  null | ((input: Redacted.Redacted<string>) => Effect.Effect<Derivatives, PhotoRejected>)
>("@fridgedoor/server/PhotoProcessor", { defaultValue: () => null });

export const PhotoGateLive = Layer.effect(
  PhotoGate,
  Effect.gen(function* () {
    const config = yield* AdminConfiguration;
    const processor = yield* PhotoProcessor;

    return PhotoGate.of((response, { endpoint }) =>
      Effect.gen(function* () {
        yield* HttpEffect.appendPreResponseHandler((_request, resolved) =>
          Effect.succeed(HttpServerResponse.setHeader(resolved, "cache-control", "no-store")),
        );

        if (config.mode !== "protected" || !processor) return yield* new AdminForbidden();

        const request = yield* HttpServerRequest.HttpServerRequest;
        const limit = endpoint.identifier === "upload" ? 1_400_000 : 4096;

        if (
          Number(request.headers["content-length"]) > limit ||
          request.headers["content-encoding"] !== undefined
        )
          return yield* new AdminForbidden();

        return yield* response.pipe(
          Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(limit)),
        );
      }),
    );
  }),
);
