import { Effect } from "effect";
import { SaxesParser } from "saxes";
import { CalDavError } from "./caldav-http.ts";

export const dav = "DAV:";

export const caldav = "urn:ietf:params:xml:ns:caldav";

export const calendarServer = "http://calendarserver.org/ns/";

export const apple = "http://apple.com/ns/ical/";

interface XmlNode {
  readonly local: string;
  readonly uri: string;
  readonly name: string | undefined;
  readonly children: XmlNode[];
  text: string;
}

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

export const children = (node: XmlNode | undefined, uri: string, local: string) =>
  node?.children.filter((element) => element.uri === uri && element.local === local) ?? [];

export const child = (node: XmlNode | undefined, uri: string, local: string) =>
  node?.children.find((element) => element.uri === uri && element.local === local);

export const value = (node: XmlNode | undefined, uri: string, local: string) =>
  child(node, uri, local)?.text.trim() || undefined;

export const status = (node: XmlNode) =>
  Number(/^HTTP\/\S+\s+(\d{3})(?:\s|$)/.exec(value(node, dav, "status") ?? "")?.[1]);

export const successfulStatus = (code: number) => code >= 200 && code < 300;

export function property(response: XmlNode | undefined, uri: string, local: string) {
  for (const entry of children(response, dav, "propstat")) {
    if (!successfulStatus(status(entry))) continue;

    const found = child(child(entry, dav, "prop"), uri, local);

    if (found !== undefined) return found;
  }

  return undefined;
}

export const multistatus = (text: string) =>
  parseXml(text).pipe(
    Effect.flatMap((root) =>
      root.uri === dav && root.local === "multistatus" ? Effect.succeed(root) : invalidResponse(),
    ),
  );

export const escapeXml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
