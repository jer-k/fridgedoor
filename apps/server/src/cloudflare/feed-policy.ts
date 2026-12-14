import { IcsFeedError } from "@fridgedoor/calendar/sync";
import { Effect, Layer } from "effect";
import ipaddr from "ipaddr.js";
import { IcsFeedPolicy } from "../feeds/feed-policy.ts";

export const checkDestination = (address: string) =>
  Effect.suspend(() => {
    const hostname = new URL(address).hostname.replace(/^\[|\]$|\.$/g, "").toLowerCase();

    const blocked = ipaddr.isValid(hostname)
      ? ipaddr.process(hostname).range() !== "unicast"
      : !hostname.includes(".") || hostname.endsWith(".localhost") || hostname.endsWith(".local");

    return blocked
      ? new IcsFeedError({
          kind: "destination",
          message: "Feed destination is on a blocked network",
        })
      : Effect.void;
  });

export const WorkerFeedPolicy = Layer.succeed(IcsFeedPolicy, { checkDestination });
