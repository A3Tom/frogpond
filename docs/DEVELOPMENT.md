# Developing Frogpond

[Back to the README](../README.md) · [Using Frogpond](USAGE.md) · [Release builds](RELEASES.md)

Frogpond uses Vue 3, TypeScript, and Vite. Use npm with the existing lockfile and Node.js **22.18+ in the Node 22 release line, or 24.12+**, as declared in [package.json](../package.json).

## Run and build

From the repository root:

```sh
npm install
npm run dev
```

Open the URL printed by Vite. The development server uses the tracked empty package catalog. Its browser storage is separate from the installed extension.

```sh
npm run build
```

The build checks TypeScript, builds core into `dist`, restores installed local packages, and verifies the extension output. [Load `dist` unpacked](USAGE.md#install), then reload the extension and open a fresh new tab after each core rebuild. `npm run preview` serves the built output with its installed catalog; preview still uses separate browser storage.

## Check changes

```sh
npm run check
```

This runs the tests and complete core build. During development, `npm test` and `npm run typecheck` run individual checks. Tests cover workspace interactions, plugin cleanup and data retention, shared requests, and connection invalidation. `node scripts/verify-extension.mjs` checks an existing build's manifest, assets, and installed packages.

For package-only changes, run that package's typecheck/build and verify its installed artifact. Documentation changes need link, command, and example checks rather than the core test suite.

Load the extension in Chrome and Edge to check browser-specific behavior, including CSP and permissions. Reload its extension card, open a fresh tab, enable changed packages and widgets in **Customize**, and exercise the changed views. For shared sources, check two connections and shared consumers. Vite preview and jsdom do not establish extension compatibility.

## Local packages

New optional panels, widgets, and integrations should be independently built packages. Start with the [authoring guide](PLUGIN_AUTHORING.md); the [agent guide](PLUGIN_AGENT_GUIDE.md) provides a standalone Vue/Vite starter and an agent task prompt. [src/plugins/sdk.ts](../src/plugins/sdk.ts) is the authoritative version-1 API. These are trusted local packages; the SDK is not a hostile-code sandbox.

Build and install the four examples:

```sh
npm run build
npm run examples:build
npm run addons:install -- examples/pinned-links/dist examples/demo-source/dist examples/demo-items/dist examples/demo-summary/dist
```

Pinned links provides a panel and optional widget. The demo source and two consumers demonstrate sharing a connection and using a second connection to the same source. To build one supported example, use `npm run examples:build -- pinned-links`; the script has a fixed list of names and does not discover new directories.

Compile all included packages, then install them with the following commands.

```sh
npm run addons:build
npm run addons:install -- \
  examples/pinned-links/dist examples/demo-source/dist examples/demo-items/dist examples/demo-summary/dist \
  addons/repository-activity/dist/github-source addons/repository-activity/dist/local-source \
  addons/repository-activity/dist/azure-source addons/repository-activity/dist/plugin \
  addons/repository-activity/dist/pipelines-plugin \
  addons/curated-links/dist addons/fuzzy-finder/dist \
  addons/azure-resources/dist/source addons/azure-resources/dist/plugin
```

Reload the extension after installation, then enable plugins and widgets in **Customize**. See the [Links guide](../addons/curated-links/README.md), [Repositories/Pipelines guide](../addons/repository-activity/README.md), [Azure Resources guide](../addons/azure-resources/README.md), and [Fuzzy Find guide](../addons/fuzzy-finder/README.md) for their setup.

Private packages can live outside this checkout. Manage a compiled package with:

```sh
npm run addons:install -- /absolute/path/to/package/dist
npm run addons:list
npm run addons:remove -- package.id
npm run addons:restore
```

The installer keeps a durable, gitignored copy in `.frogpond-addons/packages/` and generates `dist/addons/` and its catalog. A core build recreates `dist` and restores those copies; it does not recompile package sources. After editing a package, rebuild and reinstall it before reloading the extension. Installing a compatible package does not require rebuilding core. Removing a package retains browser-saved data for its stable ID.

Preserve the durable store. Do not hand-edit generated catalogs or commit private packages, credentials, browser data, or build output. Keep the tracked [public catalog](../public/addons/catalog.json) empty.

## Find the code

| Location | Responsibility |
| --- | --- |
| [src/App.vue](../src/App.vue) | Page composition, panels, widgets, and plugin integration |
| [src/components/](../src/components/) | Host interface components |
| [src/composables/useWorkspace.ts](../src/composables/useWorkspace.ts) | Versioned settings, lists, tasks, and persistence |
| [src/composables/useClock.ts](../src/composables/useClock.ts) | Local time, date, and greeting |
| [src/services/photos.ts](../src/services/photos.ts) | Photo metadata and daily selection |
| [src/plugins/](../src/plugins/) | SDK, catalog, lifecycle, scoped storage, and shared connections |
| [examples/](../examples/) | Independent example packages |
| [addons/](../addons/) | Add-on panels, search, and data sources |
| [scripts/addons.mjs](../scripts/addons.mjs) | Package installation, removal, and restore |
| [src/types.ts](../src/types.ts) | Shared state types |
| [public/manifest.json](../public/manifest.json) | Extension configuration, permissions, and CSP |
| [tests/](../tests/) | Core Vitest and Vue interaction tests |

Keep executable code local and precompiled. Bundle private Vue runtimes for plugins and mount only inside the supplied element. Preserve persisted data and connection IDs. The host owns shells and placement; packages own their content and preferences. Placement currently uses presets.

When adding photographs, keep verified attribution and licensing with the catalog and [background credits](../public/backgrounds/CREDITS.md). Keep provider secrets out of shipped browser code.
