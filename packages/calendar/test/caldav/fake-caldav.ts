import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

export const genericBase = "https://calendar.example.test";

export const partition = "https://p07-caldav.icloud.com";

export const calendarPath = "/home/family/";

export const username = "ada@example.test";

export const password = "fake-app-specific-password";

export const basicHeader = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;

const open =
  '<w:multistatus xmlns:w="DAV:" xmlns:k="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/" xmlns:s="http://calendarserver.org/ns/">';

export const multi = (content: string): Response =>
  new Response(open + content + "</w:multistatus>", {
    status: 207,
    headers: { "content-type": "application/xml" },
  });

const status = (code: number) => `<w:status>HTTP/1.1 ${code} Status</w:status>`;

const href = (path: string) => `<w:href>${path}</w:href>`;

const properties = (content: string) =>
  `<w:propstat><w:prop>${content}</w:prop>${status(200)}</w:propstat>`;

const item = (path: string, content: string) => `<w:response>${href(path)}${content}</w:response>`;

const prop = (path: string, content: string) => item(path, properties(content));

const etag = (tag: string) => `<w:getetag>${tag}</w:getetag>`;

const token = (revision: number) => `<w:sync-token>token-${revision}</w:sync-token>`;

export const ics = (uid: string, title: string, master = "", overrides = "") =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CalDAV Test//EN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    "DTSTAMP:20260301T090000Z",
    "DTSTART:20260304T090000Z",
    "DTEND:20260304T093000Z",
    `SUMMARY:${title}`,
    master,
    "END:VEVENT",
    overrides,
    "END:VCALENDAR",
    "",
  ]
    .filter((line) => line !== "")
    .join("\r\n") + "\r\n";

interface Request {
  readonly url: URL;
  readonly body: string;
  readonly method: string | undefined;
  readonly authorization: string | null;
  readonly depth: string | null;
  readonly redirect: RequestInit["redirect"];
}

interface Resource {
  readonly body: string | null;
  readonly etag: string;
}

export function makeFakeCalDav({ icloud = false, sync = true, ctag = true, pageSize = 2 } = {}) {
  const base = icloud ? "https://caldav.icloud.com" : genericBase;
  const collection = (icloud ? partition : base) + calendarPath;
  const resources = new Map<string, Resource>();
  const changes: { readonly path: string; readonly revision: number }[] = [];
  const requests: Request[] = [];

  const failures: {
    readonly match: (request: Request) => boolean;
    readonly response: Response | Promise<Response>;
  }[] = [];

  let revision = 0;
  const expiredTokens = new Set<number>();

  const syncProperties = () =>
    (sync
      ? "<w:supported-report-set><w:supported-report><w:report><w:sync-collection/></w:report></w:supported-report></w:supported-report-set>" +
        token(revision)
      : "") + (ctag ? `<s:getctag>tag-${revision}</s:getctag>` : "");

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname;

    const request = {
      url,
      body: init?.body == null ? "" : await new Response(init.body).text(),
      method: init?.method,
      authorization: new Headers(init?.headers).get("authorization"),
      depth: new Headers(init?.headers).get("depth"),
      redirect: init?.redirect,
    };

    requests.push(request);
    const override = failures.findIndex(({ match }) => match(request));

    if (override >= 0) {
      const failure = failures.splice(override, 1)[0];

      if (failure !== undefined) return failure.response;
    }

    if (request.authorization !== basicHeader) {
      return new Response("Credentials rejected", { status: 401 });
    }

    if (path === "/.well-known/caldav")
      return Response.redirect(icloud ? partition + "/dav/" : base + "/dav/", 301);

    if (request.method === "PROPFIND" && path === "/dav/") {
      return multi(
        prop(path, `<w:current-user-principal>${href("/principal/")}</w:current-user-principal>`),
      );
    }

    if (request.method === "PROPFIND" && path === "/principal/") {
      return multi(prop(path, `<k:calendar-home-set>${href("/home/")}</k:calendar-home-set>`));
    }

    if (request.method === "PROPFIND" && path === "/home/") {
      return multi(
        prop(path, "<w:resourcetype><w:collection/></w:resourcetype>") +
          prop(
            calendarPath,
            "<w:resourcetype><w:collection/><k:calendar/></w:resourcetype>" +
              "<w:displayname>Family &amp; friends</w:displayname><a:calendar-color>#FFAABBFF</a:calendar-color>" +
              '<k:supported-calendar-component-set><k:comp name="VEVENT"/></k:supported-calendar-component-set>' +
              syncProperties(),
          ) +
          prop(
            "/home/tasks/",
            '<w:resourcetype><k:calendar/></w:resourcetype><k:supported-calendar-component-set><k:comp name="VTODO"/></k:supported-calendar-component-set>',
          ),
      );
    }

    if (path !== calendarPath) return new Response(null, { status: 404 });

    if (request.method === "PROPFIND") return multi(prop(path, syncProperties()));

    if (request.method !== "REPORT") return new Response(null, { status: 405 });

    if (request.body.includes("d:sync-collection")) {
      if (!sync) return new Response(null, { status: 405 });

      if (request.depth !== "0") return new Response(null, { status: 400 });

      const from = Number(/<d:sync-token>token-(\d+)/.exec(request.body)?.[1] ?? 0);

      if (expiredTokens.delete(from)) {
        return new Response('<w:error xmlns:w="DAV:"><w:valid-sync-token/></w:error>', {
          status: 403,
        });
      }

      const remaining = changes.filter((change) => change.revision > from);
      const page = remaining.slice(0, pageSize);
      const truncated = remaining.length > pageSize;

      const entries = [...new Set(page.map((change) => change.path))].map((key) => {
        const resource = resources.get(key);

        return resource === undefined
          ? item(key, "<w:propstat><w:prop><w:getetag/></w:prop>" + status(404) + "</w:propstat>")
          : prop(key, etag(resource.etag));
      });

      if (truncated) {
        entries.push(
          item(path, status(507) + "<w:error><w:number-of-matches-within-limits/></w:error>"),
        );
      }

      return multi(
        entries.join("") + token(truncated ? (page.at(-1)?.revision ?? from) : revision),
      );
    }

    if (request.body.includes("c:calendar-query")) {
      if (request.depth !== "1") return new Response(null, { status: 400 });

      return multi(
        [...resources].map(([key, resource]) => prop(key, etag(resource.etag))).join(""),
      );
    }

    if (request.body.includes("c:calendar-multiget")) {
      if (request.depth !== null) return new Response(null, { status: 400 });

      const wanted = [...request.body.matchAll(/<d:href>([^<]*)<\/d:href>/g)].map(
        (match) => match[1] ?? "",
      );

      return multi(
        wanted
          .map((key) => {
            const resource = resources.get(key);

            return resource === undefined
              ? item(key, status(404))
              : prop(
                  key,
                  etag(resource.etag) +
                    (resource.body === null
                      ? "<k:calendar-data><k:unexpected/></k:calendar-data>"
                      : `<k:calendar-data><![CDATA[${resource.body}]]></k:calendar-data>`),
                );
          })
          .join(""),
      );
    }

    return new Response(null, { status: 400 });
  };

  return {
    base,
    collection,
    requests,
    layer: FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
    put: (name: string, body: string | null, tag = `"rev-${revision + 1}"`) => {
      const path = calendarPath + name;
      resources.set(path, { body, etag: tag });
      changes.push({ path, revision: ++revision });
    },
    remove: (name: string) => {
      const path = calendarPath + name;
      resources.delete(path);
      changes.push({ path, revision: ++revision });
    },
    expireToken: (tokenRevision: number) => {
      expiredTokens.add(tokenRevision);
    },
    respondOnce: (match: (request: Request) => boolean, response: Response | Promise<Response>) => {
      failures.push({ match, response });
    },
  };
}
