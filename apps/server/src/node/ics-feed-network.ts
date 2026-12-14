import { NodeHttpClient } from "@effect/platform-node";
import { IcsFeedError } from "@fridgedoor/calendar/sync";
import { Config, Context, Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { lookup } from "node:dns";
import { IcsFeedPolicy } from "../feeds/feed-policy.ts";
import { BlockList, isIP, type LookupFunction } from "node:net";

const ipFamily = (address: string): "ipv4" | "ipv6" | undefined => {
  switch (isIP(address)) {
    case 4:
      return "ipv4";
    case 6:
      return "ipv6";
    default:
      return undefined;
  }
};

const privateAddresses = new BlockList();

for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 4],
  ["255.255.255.255", 32],
] as const) {
  privateAddresses.addSubnet(address, prefix, "ipv4");
}

for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  privateAddresses.addSubnet(address, prefix, "ipv6");
}

const normalizeHost = (hostname: string) => hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "");

const allowEntries = (value: string) =>
  value.trim() === "" ? [] : value.split(",").map((entry) => entry.trim());

const subnet = (entry: string) => {
  const parts = entry.split("/");
  const [address = "", bits = ""] = parts;
  const family = ipFamily(address);

  if (parts.length !== 2 || family === undefined || !/^\d{1,3}$/.test(bits)) return undefined;

  const prefix = Number(bits);

  if (prefix > (family === "ipv4" ? 32 : 128)) return undefined;

  return { address, family, prefix };
};

const validEntry = (entry: string) => {
  if (entry.includes("/")) return subnet(entry) !== undefined;

  const hostname = normalizeHost(entry);

  if (isIP(hostname) !== 0) return true;

  return (
    hostname.length <= 253 &&
    hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    !/[[\]]/.test(entry)
  );
};

const allowedHosts = Schema.String.check(
  Schema.makeFilter((value) => allowEntries(value).every(validEntry), {
    expected: "a comma-separated list of calendar hostnames and IP CIDRs",
  }),
);

const allowConfig = Config.schema(allowedHosts, "CALENDAR_ALLOWED_HOSTS").pipe(
  Config.withDefault(""),
);

const legacyAllowConfig = Config.schema(allowedHosts, "CALENDAR_ICS_ALLOWED_HOSTS").pipe(
  Config.withDefault(""),
);

const blockedMessage = "Feed destination is on a blocked network";

const makePolicy = Effect.gen(function* () {
  const entries = [...allowEntries(yield* allowConfig), ...allowEntries(yield* legacyAllowConfig)];
  const hosts = new Set<string>();
  const allowedAddresses = new BlockList();

  for (const entry of entries) {
    const range = subnet(entry);

    if (range === undefined) hosts.add(normalizeHost(entry));
    else allowedAddresses.addSubnet(range.address, range.prefix, range.family);
  }

  const permittedIp = (hostname: string, address: string) => {
    const family = ipFamily(address);

    return (
      family !== undefined &&
      (hosts.has(normalizeHost(hostname)) ||
        allowedAddresses.check(address, family) ||
        !privateAddresses.check(address, family))
    );
  };

  const checkDestination = (address: string) => {
    const hostname = normalizeHost(new URL(address).hostname);

    return isIP(hostname) === 0 || permittedIp(hostname, hostname)
      ? Effect.void
      : new IcsFeedError({ kind: "destination", message: blockedMessage });
  };

  const connectLookup: LookupFunction = (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error !== null) {
        callback(error, "");

        return;
      }

      const allowed = addresses.filter(({ address }) => permittedIp(hostname, address));
      const [first] = allowed;

      if (first === undefined) {
        callback(new Error(blockedMessage), "");

        return;
      }

      if (options.all === true) callback(null, allowed);
      else callback(null, first.address, first.family);
    });
  };

  return { checkDestination, connectLookup };
});

const NodeFeedNetworkService = Context.Service<Effect.Success<typeof makePolicy>>(
  "@fridgedoor/server/NodeFeedNetwork",
);

const NodeFeedNetwork = Layer.effect(NodeFeedNetworkService, makePolicy);

export const IcsFeedPolicyLive = Layer.effect(
  IcsFeedPolicy,
  Effect.map(NodeFeedNetworkService, ({ checkDestination }) => ({ checkDestination })),
).pipe(Layer.provide(NodeFeedNetwork));

export const IcsFeedHttpLive = FetchHttpClient.layer.pipe(
  Layer.provide(
    Layer.effect(
      FetchHttpClient.Fetch,
      Effect.gen(function* () {
        const { connectLookup } = yield* NodeFeedNetworkService;

        const dispatcher = yield* NodeHttpClient.makeDispatcherOptions({
          connect: { lookup: connectLookup },
        });

        return ((input, init) => {
          const request = { ...init, dispatcher };

          return fetch(input, request);
        }) satisfies typeof fetch;
      }),
    ),
  ),
  Layer.provide(NodeFeedNetwork),
);
