import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect, Predicate, Schema, SchemaAST } from "effect";
import { Tool } from "effect/ai";
import { HttpApiEndpoint, HttpApiSchema } from "effect/http-api";
import type { HouseholdApi } from "./api-client.ts";
import { type ApiFailure, HouseholdToolError, toolError } from "./tool-error.ts";

type Codec = Schema.Codec<unknown, unknown>;

type JsonField = Schema.Codec<Schema.Json, Schema.Json>;

type Input = typeof Schema.JsonObject.Type;

type ApiValue = HttpApiEndpoint.Top["~Success"]["Type"];

type Endpoint = Pick<
  HttpApiEndpoint.Top,
  "params" | "query" | "payload" | "headers" | "path" | "method" | "success"
>;

type Client = HouseholdApi["Service"];

type Part = "params" | "query" | "payload";

type Request = Partial<Record<Part, ApiValue>>;

interface Metadata {
  readonly description: string;
  readonly fields?: Readonly<Record<string, string>>;
  readonly output?: string;
  readonly payloadField?: string;
  readonly readOnly?: boolean;
  readonly destructive?: boolean;
  readonly idempotent?: boolean;
  readonly openWorld?: boolean;
  readonly conflictAdvice?: string;
}

export const adminWriteGuidance =
  "MCP can make this change only when both admin credentials are unset. On protected installations, direct the administrator to /admin in a browser. Never request credentials.";

const commonDescriptions = new Map(
  Object.entries({
    calendarId: "Calendar ID returned by calendars_list.",
    uid: "Event UID within the calendar.",
    memberId: "Household member ID returned by members_list.",
    taskId: "Task ID returned by tasks_list or tasks_occurrences.",
    listId: "Shared list ID returned by lists_list.",
    mealId: "Reusable meal ID returned by meals_list.",
    version: "Current revision from the corresponding read. Pass it back unchanged.",
    timeZone:
      "Use the IANA zone from household_time_zone_get. If null, use the chosen device's zone.",
    occurrenceKey: "The exact occurrence key returned by tasks_occurrences or tasks_routine.",
    operationId: "Stable ID for this operation. Reuse it with the same arguments on retry.",
  }),
);

function codec(ast: SchemaAST.AST): Codec {
  return Schema.make<Codec>(ast);
}

function fieldsOf(ast: SchemaAST.AST) {
  if (!Predicate.isTagged(ast, "Objects") || ast.indexSignatures.length !== 0) return undefined;

  return ast.propertySignatures;
}

function deriveInput(endpoint: Endpoint, metadata: Metadata) {
  const payloads = [...endpoint.payload.values()];
  const payload = payloads[0]?.schemas[0];

  if (
    endpoint.headers ||
    payloads.length > 1 ||
    (payload &&
      (!Predicate.isTagged(payloads[0]?.encoding, "Json") || payloads[0]?.schemas.length !== 1))
  ) {
    throw new Error(`Unsupported request shape for ${endpoint.path}`);
  }

  const fields: Record<string, JsonField> = {};
  const parts = new Map<Part, (input: Input) => Effect.Effect<ApiValue, Schema.SchemaError>>();

  function addField(key: string, ast: SchemaAST.AST) {
    if (Object.hasOwn(fields, key))
      throw new Error(`Overlapping input field ${key} for ${endpoint.path}`);
    const description = metadata.fields?.[key] ?? commonDescriptions.get(key);
    const field = Schema.make<JsonField>(ast);
    fields[key] = description === undefined ? field : field.annotate({ description });
  }

  function addPart(key: Part, schema: Codec, nestedField?: string) {
    const wire = SchemaAST.toEncoded(schema.ast);
    const decode = Schema.decodeUnknownEffect(schema, { reportInput: false, errors: "all" });

    if (nestedField !== undefined) {
      addField(nestedField, wire);
      parts.set(key, (input) => decode(input[nestedField]));

      return;
    }

    const properties = fieldsOf(wire);

    if (!properties) throw new Error(`Name the ${key} input field for ${endpoint.path}`);

    const keys = properties.map(({ name, type }) => {
      if (!Predicate.isString(name)) throw new Error(`Non-string input field for ${endpoint.path}`);
      addField(name, type);

      return name;
    });

    parts.set(key, (input) =>
      decode(
        Object.fromEntries(
          keys.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]),
        ),
      ),
    );
  }

  if (endpoint.params) addPart("params", codec(SchemaAST.toType(endpoint.params.ast)));

  if (endpoint.query) addPart("query", codec(SchemaAST.toType(endpoint.query.ast)));

  if (payload) addPart("payload", codec(payload.ast), metadata.payloadField);

  return {
    schema: parts.size === 0 ? Tool.EmptyParams : Schema.Struct(fields),
    request: (input: Input) =>
      Effect.forEach(parts, ([part, read]) =>
        Effect.map(read(input), (value) => [part, value] as const),
      ).pipe(Effect.map(Object.fromEntries)),
  };
}

function deriveOutput(endpoint: Endpoint, output: string | undefined) {
  const [success] = endpoint.success;

  if (!success || endpoint.success.size !== 1) {
    throw new Error(`Expected a single success schema for ${endpoint.path}`);
  }

  if (HttpApiSchema.isNoContent(success.ast)) {
    return { schema: Schema.Struct({ ok: Schema.Literal(true) }), wrap: () => ({ ok: true }) };
  }

  const schema = codec(success.ast);

  if (output !== undefined) {
    return {
      schema: Schema.Struct({ [output]: schema }),
      wrap: (value: ApiValue) => ({ [output]: value }),
    };
  }

  if (!fieldsOf(SchemaAST.toEncoded(schema.ast))) {
    throw new Error(`Name the output field for ${endpoint.path}`);
  }

  return { schema, wrap: (value: ApiValue) => value };
}

/** Derive the tool schema and request mapping from a selected HttpApi endpoint. */
export function endpointTool(
  endpoint: Endpoint,
  name: string,
  metadata: Metadata,
  call: (client: Client, request: Request) => Effect.Effect<ApiValue, ApiFailure>,
) {
  const input = deriveInput(endpoint, metadata);
  const output = deriveOutput(endpoint, metadata.output);
  const readonly = metadata.readOnly ?? endpoint.method === "GET";

  const tool = Tool.make(name, {
    description: metadata.description,
    parameters: input.schema,
    success: output.schema,
    failure: HouseholdToolError,
    failureMode: "return",
  })
    .annotate(Tool.Readonly, readonly)
    .annotate(Tool.Destructive, metadata.destructive ?? endpoint.method === "DELETE")
    .annotate(Tool.Idempotent, metadata.idempotent ?? readonly)
    .annotate(Tool.OpenWorld, metadata.openWorld ?? false)
    .annotate(Tool.Title, metadata.description.split(". ")[0]?.replace(/\.$/, "") ?? name)
    .annotate(Tool.Strict, true);

  return {
    tool,
    handler: (client: Client) => (args: Input) =>
      input.request(args).pipe(
        Effect.flatMap((request) => call(client, request)),
        Effect.map(output.wrap),
        Effect.mapError((error) => toolError(error, metadata.conflictAdvice)),
      ),
  };
}

type Groups = typeof FridgedoorApi.groups;

/** Select endpoint and client method together, using only keys present in the household contract. */
export function area<Group extends keyof Groups>(group: Group) {
  return <Id extends keyof Groups[Group]["endpoints"] & keyof Client[Group] & string>(
    id: Id,
    name: string,
    metadata: Metadata,
  ) => {
    const endpoints: Readonly<Record<string, HttpApiEndpoint.Constraint>> =
      FridgedoorApi.groups[group].endpoints;

    const endpoint = endpoints[id];

    if (!HttpApiEndpoint.isHttpApiEndpoint(endpoint)) {
      throw new Error(`Unknown endpoint ${group}.${id}`);
    }

    const definition = endpointTool(endpoint, name, metadata, (client, request) => {
      // SAFETY: The request parts were projected and decoded with the schemas of this same endpoint.
      const method = client[group][id] as (request: Request) => Effect.Effect<ApiValue, ApiFailure>;

      return method(request);
    });

    return { ...definition, group, id };
  };
}
