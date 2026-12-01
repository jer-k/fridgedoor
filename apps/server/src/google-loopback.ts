import {
  authorizationUrl,
  exchangeCode,
  googleCalendarScopes,
  makePkce,
  randomUrlToken,
} from "@fridgedoor/calendar/google";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Deferred, Effect, Exit, Predicate, Redacted, Schema } from "effect";
import { HttpApiClient } from "effect/http-api";
import { createServer } from "node:http";

/** A helper failure with a message that never contains a code, token or secret. */
export class LoopbackError extends Schema.TaggedError<
  LoopbackError,
  { readonly brand: unique symbol }
>()("LoopbackError", {
  message: Schema.String,
}) {}

export interface LoopbackOptions {
  readonly serverUrl: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly port?: number;
  readonly loginHint?: string;
  readonly timeoutMs?: number;
  readonly authorizationUrl?: string;
  readonly tokenUrl?: string;
  readonly onAuthorizationUrl: (url: string) => Effect.Effect<void>;
}

interface Callback {
  readonly code: string | null;
  readonly state: string | null;
  readonly error: string | null;
}

const page =
  "fridgedoor received the Google sign-in. You can close this tab and return to the terminal.\n";

/** Listen once on 127.0.0.1 and capture the first redirect that carries a code or an error. */
const listen = (port: number) =>
  Effect.acquireRelease(
    Effect.callback<
      { readonly port: number; readonly received: Deferred.Deferred<Callback>; close: () => void },
      LoopbackError
    >((resume) => {
      const received = Deferred.makeUnsafe<Callback>();

      const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        const { searchParams } = url;

        if (url.pathname !== "/" || (!searchParams.has("code") && !searchParams.has("error"))) {
          response.writeHead(404, { connection: "close" }).end();

          return;
        }

        response
          .writeHead(200, { "content-type": "text/plain; charset=utf-8", connection: "close" })
          .end(page);

        Deferred.doneUnsafe(
          received,
          Exit.succeed({
            code: searchParams.get("code"),
            state: searchParams.get("state"),
            error: searchParams.get("error"),
          }),
        );
      });

      const close = () => {
        if (!server.listening) return;

        server.closeAllConnections();
        server.close();
      };

      server.once("error", () =>
        resume(
          Effect.fail(new LoopbackError({ message: "Could not listen on 127.0.0.1 for Google" })),
        ),
      );

      server.listen(port, "127.0.0.1", () => {
        const address = server.address();

        if (address === null || Predicate.isString(address)) {
          close();
          resume(Effect.fail(new LoopbackError({ message: "Could not read the listener port" })));

          return;
        }

        resume(Effect.succeed({ port: address.port, received, close }));
      });
    }),
    ({ close }) => Effect.sync(close),
  );

/**
 * Connect a Google account through a one-shot loopback redirect and hand its refresh token to a fridgedoor server.
 * The consent URL uses PKCE with `redirect_uri=http://127.0.0.1:<port>`. Supply an HttpClient for Google and the server.
 */
export const connectWithLoopback = Effect.fn(
  function* (options: LoopbackOptions) {
    const listener = yield* listen(options.port ?? 0);
    const redirectUri = `http://127.0.0.1:${listener.port}`;
    const state = yield* randomUrlToken();
    const pkce = yield* makePkce;

    const consent = {
      clientId: options.clientId,
      redirectUri,
      scopes: googleCalendarScopes,
      state,
      codeChallenge: pkce.challenge,
    };

    const hinted =
      options.loginHint === undefined ? consent : { ...consent, loginHint: options.loginHint };

    yield* options.onAuthorizationUrl(
      authorizationUrl(
        options.authorizationUrl === undefined
          ? hinted
          : { ...hinted, authorizationUrl: options.authorizationUrl },
      ),
    );

    const callback = yield* Deferred.await(listener.received).pipe(
      Effect.timeoutOrElse({
        duration: options.timeoutMs ?? 5 * 60 * 1000,
        orElse: () =>
          Effect.fail(new LoopbackError({ message: "Timed out waiting for the Google sign-in" })),
      }),
    );

    listener.close();

    if (callback.state !== state) {
      return yield* new LoopbackError({
        message: "The Google sign-in did not match this request. Run the helper again.",
      });
    }

    if (callback.code === null) {
      return yield* new LoopbackError({ message: "Google sign-in was cancelled" });
    }

    const exchange = {
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      code: Redacted.make(callback.code),
      codeVerifier: pkce.verifier,
      redirectUri,
    };

    const tokens = yield* exchangeCode(
      options.tokenUrl === undefined ? exchange : { ...exchange, tokenUrl: options.tokenUrl },
    ).pipe(Effect.mapError(({ message }) => new LoopbackError({ message })));

    const client = yield* HttpApiClient.make(FridgedoorApi, { baseUrl: options.serverUrl });

    return yield* client.google.connect({ payload: { refreshToken: tokens.refreshToken } }).pipe(
      Effect.catchTags({
        GoogleRequestFailed: ({ message }) => Effect.fail(new LoopbackError({ message })),
        GoogleNotConfigured: ({ message }) => Effect.fail(new LoopbackError({ message })),
      }),
      Effect.catch(() =>
        Effect.fail(new LoopbackError({ message: "The fridgedoor server rejected the account" })),
      ),
    );
  },
  Effect.scoped,
  Effect.withTracerEnabled(false),
);
