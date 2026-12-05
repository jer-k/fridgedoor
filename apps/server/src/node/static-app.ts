import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";

const notFound = HttpServerResponse.empty({ status: 404 });

const isFile = (path: string) =>
  Effect.tryPromise(() => stat(path)).pipe(
    Effect.map((entry) => entry.isFile()),
    Effect.orElseSucceed(() => false),
  );

export const staticApp = (directory: string) =>
  HttpRouter.add("GET", "/*", (request) =>
    Effect.gen(function* () {
      const url = new URL(request.url, "http://localhost");

      const decoded = yield* Effect.try(() => decodeURIComponent(url.pathname)).pipe(
        Effect.orElseSucceed(() => ""),
      );

      const parts = decoded.split("/");

      if (
        !decoded ||
        /[\\\0]/.test(decoded) ||
        parts.some((part) => part === "." || part === "..") ||
        parts[1] === "api"
      ) {
        return notFound;
      }

      const requested = join(directory, decoded);

      if (yield* isFile(requested)) return yield* HttpServerResponse.file(requested);

      if (extname(decoded)) return notFound;

      return yield* HttpServerResponse.file(join(directory, "index.html"));
    }).pipe(Effect.orElseSucceed(() => notFound)),
  );
