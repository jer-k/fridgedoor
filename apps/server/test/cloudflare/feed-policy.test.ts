import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { checkDestination } from "../../src/cloudflare/feed-policy.ts";

it.effect.each([
  "localhost.",
  "feeds.localhost",
  "calendar.local",
  "intranet",
  "127.1",
  "0x7f000001",
  "10.0.0.1",
  "100.64.1.1",
  "172.16.0.1",
  "192.168.1.1",
  "169.254.169.254",
  "[::1]",
  "[::ffff:127.0.0.1]",
  "[fc00::1]",
  "[fe80::1]",
])("blocks a local feed host (%s)", (host) =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(checkDestination(`https://${host}/calendar`));

    assert.strictEqual(error.kind, "destination");
  }),
);

it.effect.each(["feed.example.test", "1.1.1.1", "[2606:4700:4700::1111]"])(
  "permits a public feed host (%s)",
  (host) => checkDestination(`https://${host}/calendar`),
);
