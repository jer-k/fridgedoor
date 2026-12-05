import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep } from "node:path";

const notFound = HttpServerResponse.empty({ status: 404 });

const resolveFile = (root: string, name: string) =>
  Effect.gen(function* () {
    const path = yield* Effect.tryPromise(() => realpath(join(root, name))).pipe(
      Effect.orElseSucceed(() => undefined),
    );

    if (path === undefined) return undefined;

    const withinRoot = relative(root, path);

    if (withinRoot === ".." || withinRoot.startsWith(`..${sep}`) || isAbsolute(withinRoot)) {
      return yield* Effect.fail(notFound);
    }

    const entry = yield* Effect.tryPromise(() => stat(path));

    return entry.isFile() ? path : undefined;
  });

export const staticApp = (directory: string) =>
  HttpRouter.use((router) =>
    Effect.gen(function* () {
      const root = yield* Effect.tryPromise(() => realpath(directory)).pipe(
        Effect.orElseSucceed(() => undefined),
      );

      yield* router.add("GET", "/*", (request) =>
        Effect.gen(function* () {
          if (root === undefined) return notFound;

          const url = new URL(request.url, "http://localhost");
          const decoded = yield* Effect.try(() => decodeURIComponent(url.pathname));
          const parts = decoded.split("/");

          if (
            !decoded ||
            /[\\\0]/.test(decoded) ||
            parts.some((part) => part === "." || part === "..") ||
            parts[1] === "api"
          ) {
            return notFound;
          }

          const requested = yield* resolveFile(root, decoded);

          if (requested !== undefined) return yield* HttpServerResponse.file(requested);

          if (extname(decoded)) return notFound;

          const index = yield* resolveFile(root, "index.html");

          return index === undefined ? notFound : yield* HttpServerResponse.file(index);
        }).pipe(Effect.orElseSucceed(() => notFound)),
      );
    }),
  );
