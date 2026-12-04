import { Effect } from "effect";
import { SaxesParser } from "saxes";
import { CalDavError } from "./caldav-http.ts";

/** Expanded XML names used by CalDAV discovery and reports. */
export const dav = "DAV:";

/** Namespace of calendar collection and resource properties. */
export const caldav = "urn:ietf:params:xml:ns:caldav";

/** Namespace used by the CalendarServer collection change tag. */
export const calendarServer = "http://calendarserver.org/ns/";

/** Namespace used for Apple calendar colours. */
export const apple = "http://apple.com/ns/ical/";

interface XmlNode {
  readonly local: string;
  readonly uri: string;
  readonly name: string | undefined;
  readonly children: XmlNode[];
  text: string;
}

/** Safe error used when a DAV response cannot be interpreted. */
export const invalidResponse = () =>
  new CalDavError({ kind: "response", message: "CalDAV server returned an invalid DAV response" });

/** Parse namespace-aware DAV XML without DTDs or user-defined entities. */
export const parseXml = (text: string) =>
  Effect.try({
    try: () => {
      const parser = new SaxesParser({ xmlns: true });
      const stack: XmlNode[] = [];
      let root: XmlNode | undefined;

      parser.on("doctype", () => {
        throw invalidResponse();
      });
      parser.on("opentag", (tag) => {
        if (stack.length >= 64) throw invalidResponse();

        const node: XmlNode = {
          local: tag.local,
          uri: tag.uri,
          name: tag.attributes.name?.value,
          children: [],
          text: "",
        };

        stack.at(-1)?.children.push(node);
        root ??= node;
        stack.push(node);
      });

      const append = (value: string) => {
        const node = stack.at(-1);

        if (node !== undefined) node.text += value;
      };

      parser.on("text", append);
      parser.on("cdata", append);
      parser.on("closetag", () => {
        stack.pop();
      });
      parser.write(text).close();

      if (root === undefined) throw invalidResponse();

      return root;
    },
    catch: invalidResponse,
  });

/** Read matching child elements by expanded name. */
export const children = (node: XmlNode | undefined, uri: string, local: string) =>
  node?.children.filter((element) => element.uri === uri && element.local === local) ?? [];

/** Read the first child with the given expanded name. */
export const child = (node: XmlNode | undefined, uri: string, local: string) =>
  node?.children.find((element) => element.uri === uri && element.local === local);

/** Read the first matching child's trimmed text. */
export const value = (node: XmlNode | undefined, uri: string, local: string) =>
  child(node, uri, local)?.text.trim() || undefined;

/** Read the status code from a DAV response or property block. */
export const status = (node: XmlNode) =>
  Number(/^HTTP\/\S+\s+(\d{3})(?:\s|$)/.exec(value(node, dav, "status") ?? "")?.[1]);

/** Whether a DAV response or property status indicates success. */
export const successfulStatus = (code: number) => code >= 200 && code < 300;

/** Read a property from a successful DAV property block. */
export function property(response: XmlNode | undefined, uri: string, local: string) {
  for (const entry of children(response, dav, "propstat")) {
    if (!successfulStatus(status(entry))) continue;

    const found = child(child(entry, dav, "prop"), uri, local);

    if (found !== undefined) return found;
  }

  return undefined;
}

/** Check that the document is a DAV multistatus and return its root. */
export const multistatus = (text: string) =>
  parseXml(text).pipe(
    Effect.flatMap((root) =>
      root.uri === dav && root.local === "multistatus" ? Effect.succeed(root) : invalidResponse(),
    ),
  );

/** Escape values interpolated into request XML. */
export const escapeXml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
