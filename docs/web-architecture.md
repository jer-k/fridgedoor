# Web architecture

Follow Effect UI’s [Organizing an Effect UI app](https://github.com/Effect-TS/effect/blob/f8fee5fe53be8a6f483206962528f65addfd37ec/ai-docs/src/90_ui/02_composition/70_project-structure.ts).
The link pins the layout decision independently of the installed Effect version.
Use the installed version for API signatures. The [domain map](domain-map.md)
lists the files that implement each household area today.

The layout below is the migration target. The current test runners still
discover web tests under `apps/web/test/`. Move tests with their discovery
rules. The protected Orchard library remains under `components/ui/` until
its move to `kit/` includes the same protections.

## Where does this file go?

Start with the type the code reads, displays or edits. A **slice** is the
folder for that type and its dependent types. An allowance account, its
earnings review and its history belong together even when the user reaches
them through Settings.

```text
apps/web/src/
  app.ts
  main.ts
  routes.ts
  domain/
    allowances/
      allowance-amount.ts
  allowances/
    components/
      allowance-settings.ts
      allowance-settings.play.test.ts
    queries/
      allowance-history.ts
      list-allowances.ts
      review-allowances.ts
  api/
    services/
      api.ts
  components/
    app-shell/
      app-shell.ts
  kit/
    button.ts
  pages/
    settings.ts
```

This example shows ownership. A URL such as `/settings/allowances` would add
a page in `pages/settings/`. The allowance queries and editor would stay put.

- **Slice names** come from the plural domain type. Use a singular name for
  a singleton. For a service without a domain type, drop the role suffix
  from its name. The server client belongs to `api/`.
- **Related types** stay together when one exists only through the other.
  A type with its own service, list or page gets its own slice. A component
  alone does not create one.
- **Slice contents** go in `services/`, `queries/` or `components/`. Create
  only the directories used. Place a service used by just one slice there.
  Put each query in its own file. For a query with no domain result, use
  the slice of the service it reads.
- **Domain code** goes in `domain/<slice>/` from the first file. Schemas,
  errors, pure functions and query tags can depend on other domain code
  and packages. Import existing shared contracts from `@fridgedoor/domain`.
- **Components** belong with the type they represent, even if they use
  other slices. A member picker belongs with members. A navigation bar
  spanning the app belongs in `components/`. Use that folder also for
  components without a domain owner. Keep one component per file. Group
  files in a named subfolder when they implement one component or share
  private helpers.
- **Kit** holds reusable headless or slotted UI. Keep it independent of
  application code.
- **Pages** map one file to each route. Mirror literal URL segments in
  folders and leave parameters out of folder names. Keep route definitions
  in `routes.ts` so links can use them without importing a page.
- **Tests and private helpers** sit beside the file they exercise or support.

## Imports and lifetimes

Use the package import pattern `"#*": "./src/*.ts"`. Within one top-level
folder, import relatively with the extension, as in
`../queries/list-allowances.ts`. Cross folders with an extensionless import
such as `#allowances/queries/list-allowances`. Root siblings use relative
imports. Slices can import one another. Check for cycles between files.

Keep a Command with the component that runs it. When two components perform
the same write, share the service method and let each component handle its
own result. Provide the component’s dependencies with `Component.provide`.
A long-lived service such as the household change stream belongs to the
component that controls its lifetime.

Entry modules supply platform dependencies such as routing and HTTP.
Define components in their own modules so tests can substitute a transport
without replacing application logic.
