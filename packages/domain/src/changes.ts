import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

/** Feed signal indicating subscription readiness or a committed change that callers can refetch. */
export const Change = Schema.Literals(["ready", "changed"]);

/**
 * The household change stream. It sends `ready` once subscribed, then `changed` after any committed household write.
 * The signal carries no data, so clients refetch what they show.
 */
export class ChangesGroup extends HttpApiGroup.make("changes").add(
  HttpApiEndpoint.get("stream", "/api/changes", {
    success: HttpApiSchema.StreamSse({ data: Change, keepAlive: "15 seconds" }),
  }),
) {}
