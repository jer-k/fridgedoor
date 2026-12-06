# Releasing Storybook for Effect UI

1. Update the version in `packages/storybook-effect-ui/package.json` and add a
   matching entry to its changelog. Merge the changes to `main`.
2. Tag the merged commit as `storybook-effect-ui-vX.Y.Z` and push that tag.
   The release workflow verifies the version and publishes the tested
   tarball to npm with provenance.

## First publish

npm requires the package to exist before a trusted publisher can be
configured. Publish the first version manually or through npm staged
publishing. For an interactive first release, run these commands from the
repository root.

```sh
release_dir=$(mktemp -d)
pnpm --filter @fridgedoor/storybook-effect-ui verify:package "$release_dir/storybook-effect-ui.tgz"
npm publish "$release_dir/storybook-effect-ui.tgz" --access public --provenance=false
```

Use the tag workflow for versions that have yet to be published. In the
package settings on npmjs.com, add a GitHub Actions trusted publisher for
`jer-k/fridgedoor` with workflow `release-storybook-effect-ui.yml` and
environment `npm`. Enable direct publishing for the trusted publisher and
complete its first successful publish within npm's two-day validation window.
The publish job uses Node 26.12.0, which bundles npm 11.20.0.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and
[npm staged publishing](https://docs.npmjs.com/staged-publishing/).
