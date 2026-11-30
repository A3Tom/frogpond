# Frogpond

A Vue 3, TypeScript, and Vite proof of concept for a calmer Chrome or Edge new tab, inspired by Momentum. Landscape photography fills the screen, the clock stays central, and multiple to-do lists keep everyday tasks close by.

## Run locally

Use Node.js 22.18+ in the Node 22 release line, or Node.js 24.12+.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. This previews the same interface used by the extension. Local preview and the installed extension have separate browser storage.

## Install as your new tab

```sh
npm run build
```

1. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this project's **`dist`** directory.
4. Open a new tab. If the browser asks whether to keep the change, accept it.

After changing core source, build again and click **Reload** on the extension's card. Open a fresh new tab to see the update. Add-on source changes need a separate build and install as described below. Removing or disabling Frogpond restores the browser's usual new-tab behavior. Another new-tab extension can compete with this one, so enable only the one you want to use. Chrome does not allow extensions to replace the incognito new-tab page.

The extension uses Manifest V3. It requests access to `api.github.com` and `dev.azure.com` for the optional repository and pipeline connections and `nativeMessaging` for the optional local repository helper. The helper runs on demand after separate registration. The Links add-on can request optional `history` and `favicon` permissions through its **Use browser page details** button to show visited page titles and cached favicons. The baseline clock, photos, and tasks do not use these permissions. See the official [Chrome page override documentation](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages) and [Edge sideloading instructions](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

## Build distributable artifacts

The [release workflow](.github/workflows/release.yml) produces clean Chrome/Edge extension ZIPs from a fresh checkout. In GitHub, open **Actions → Build release artifacts → Run workflow**, or push a version tag such as `v0.1.0`. Tags must exactly match the version in both `package.json` and `public/manifest.json`. The workflow runs the core checks, add-on tests, and release packaging tests, then uploads a **frogpond-release** artifact containing:

| File | Contents |
| --- | --- |
| `frogpond-<version>-core.zip` | Clock, photos, tasks, and the plugin host, with an empty package catalog |
| `frogpond-<version>-bundled.zip` | Core plus Links, Repositories, Pipelines, and the GitHub/local/Azure DevOps sources |
| `SHA256SUMS` | SHA-256 checksums for both ZIPs |

The bundled package list is explicit in [scripts/release.mjs](scripts/release.mjs). Packages are compiled from current source and start disabled. Demo packages, private installed packages, browser settings/tasks/links, credentials, and native helper registrations are excluded. Both variants currently retain the permissions declared in the shared extension manifest, including `nativeMessaging` and GitHub/Azure DevOps API access.

To build the same artifacts locally, use the supported Node version and Python 3 with `python3` on your PATH:

```sh
npm ci
npm run release:test
npm run release
```

Outputs go into the gitignored `releases/` directory. The release command uses temporary staging; it does not restore, replace, or read `.frogpond-addons/`, or change your installed `dist/`. It rebuilds the two bundled add-on projects in their usual build directories. ZIP entries have fixed timestamps and permissions; the checksums identify the generated files.

Download and extract the workflow artifact first, then extract the chosen extension ZIP into a permanent folder. Use **Load unpacked** at `chrome://extensions` or `edge://extensions` and select the folder containing `manifest.json`. Keep the folder in place. To update, replace its files, click **Reload**, and open a fresh new tab. The native local repository helper remains a separate machine-specific installation; its automatic registration supports Windows, Linux, and macOS. See the [helper setup](addons/repository-activity/README.md#local-helper-setup). Configuration can be transferred separately using [export/import](#export-and-import-configuration).

The pipeline uploads downloadable build artifacts; browser-store submission is a separate step. The ZIPs place `manifest.json` at their root and can also be used as the package input for a store submission. No store accounts, credentials, or publishing steps are configured.

## Baseline features

- High-resolution landscape backgrounds change with your local calendar date. Photo details show the place, photographer, source, and license.
- A local-time clock supports 12-hour and 24-hour display, optional seconds, and a greeting.
- Create, rename, and delete multiple to-do lists. Add, edit, complete, and remove tasks.
- Settings control clock placement, to-do placement, background dimming, and optional interface elements.
- In **Customize → Your layout**, **Customize icon only**, **Location icon only**, and **To-do icon only** hide each button's label independently. Labels are shown by default, and your choices are saved locally.
- **All icons only** also hides the Frogpond wordmark text and switches all four choices together; switching it off restores every label.
- Tasks and settings persist in `localStorage` and update between open tabs of the same origin.
- Independently built local plugins can add panels and optional widgets. Shared data sources support multiple named connections.
- Hide unwanted plugins from Customize, and export or import your configuration as one JSON manifest.

The initial photo provider cycles through eight curated, bundled photographs, repeating every eight days. It does not fetch a new photograph from a live service every day. Bundling keeps the baseline usable offline and requires no API key. Photo provenance is recorded in [background credits](public/backgrounds/CREDITS.md).

Data is stored in this browser profile on this device. There is no account, server, or cloud sync. Treat clearing site data or uninstalling the extension as removing its saved tasks and settings.

## Validate

```sh
npm run check
```

`npm run check` runs the tests and production build. The build also checks TypeScript and verifies the extension artifact. You can run `npm test` or `npm run typecheck` individually during development.

Tests cover the existing workspace interactions plus plugin cleanup, retained plugin data, shared connection requests, and connection invalidation. The extension verifier inspects the production manifest, scripts/styles, icons, backgrounds, and installed local packages. Loading the built `dist` folder in Chrome and Edge is the final check for browser-specific extension behavior.

## Local plugins

Build and install the included examples independently of Frogpond core:

```sh
npm run build
npm run examples:build
npm run addons:install -- examples/pinned-links/dist examples/demo-source/dist examples/demo-items/dist examples/demo-summary/dist
```

To build all ten included packages, run `npm run addons:build`. It runs the four example builds, the five repository and pipeline builds, and the curated links build. Outputs stay in `examples/<name>/dist`, `addons/repository-activity/dist/<package>`, and `addons/curated-links/dist`. This command compiles packages; installation remains a separate step. To build and reinstall all ten:

```sh
npm run addons:build
npm run addons:install -- \
  examples/pinned-links/dist examples/demo-source/dist examples/demo-items/dist examples/demo-summary/dist \
  addons/repository-activity/dist/github-source addons/repository-activity/dist/local-source \
  addons/repository-activity/dist/azure-source addons/repository-activity/dist/plugin \
  addons/repository-activity/dist/pipelines-plugin \
  addons/curated-links/dist
```

Reload the unpacked extension, then use **Customize** to enable plugins, show their widgets, and configure connections. Packages start disabled. Enabled plugin panels appear in the centered footer bar alongside Location and To-do; scroll the bar horizontally when space is limited. Pinned links provides a useful panel and optional compact widget; the demo packages show two plugins sharing a connection while also using a second connection to the same source.

The separately built [repository activity add-on](addons/repository-activity/README.md) adds an icon opening a glass drawer of GitHub commits, local file activity, and Azure DevOps repositories. Its three sources use independent named connections. Repositories and Pipelines use all configured compatible connections by default; Customize lets you choose specific connections instead. Existing nonempty selections are retained. The source selector shows only types in use. The local source uses a small on-demand Git helper; cloud sources use personal access tokens. See the add-on's setup instructions for installation, helper registration, and [Azure DevOps connections](addons/repository-activity/README.md#azure-devops-setup). The separate **Pipelines** icon opens a drawer sharing the GitHub and Azure DevOps connections. It shows active and latest runs, expandable stage/job/step progress, and pipeline favourites. Enable it in Customize; cloud tokens also need read access to Actions or Azure Builds. See [pipeline setup](addons/repository-activity/README.md#pipelines-setup).

The separately built [curated links add-on](addons/curated-links/README.md) adds a Links drawer with quick links, optional custom names, and nested lists. Star links to favourite them, then enable **Show Links widget** in Customize to see manually reorderable quick links under the clock, with favicons above truncated names. Drawer entries show a favicon followed by the custom name, visited page title, or URL. **Use browser page details** enables optional browser permissions; without them, or for unvisited pages, links use placeholder icons and URLs unless named.

Your private packages can live outside this repository. Installing or updating a compatible compiled package does not rebuild the core application. The installer keeps a gitignored local copy and restores it whenever you build Frogpond. `npm run build` restores those installed copies without recompiling add-on sources, so rebuilding an add-on also requires reinstalling it before reloading the extension. Browser-saved data survives disabling or removing a package and reinstalling its compatible ID.

In **Customize → Plugins**, use the enable switch to turn a plugin on or off. **Hide plugin** also disables it and moves it into the collapsed **Hidden plugins** list, keeping demo plugins out of the main list. Expand that list and choose **Restore** to make a plugin available again; it stays disabled until you enable it. Hiding retains its data, layout, widget choice, and selected connections.

See the [plugin and data-source authoring guide](docs/PLUGIN_AUTHORING.md) for the SDK, package format, installation commands, and examples. These are trusted local packages; credential separation in the SDK is not a security sandbox.

To have an AI coding agent build a plugin, give it the [plugin agent guide](docs/PLUGIN_AGENT_GUIDE.md) and [SDK types](src/plugins/sdk.ts). The guide includes a task prompt, a standalone Vue/Vite starter, data-source integration rules, and a minimal verification checklist.

## Export and import configuration

Open **Customize → Configuration → Export manifest** to download a JSON file containing app settings, to-do lists and tasks, the background choice, plugin preferences (including hidden plugins), plugin data, and named connection setup. Saved data for unavailable packages is included. Connection tokens/passwords and query caches are excluded.

Choose **Import manifest**, select a previously exported file, and review its summary. **Replace current configuration** replaces the current configuration and reloads the tab. Export first if you want to keep the current setup. Invalid files leave it unchanged. Restored connections keep their IDs and plugin selections but start disconnected; edit their setup to supply credentials and reconnect.

The manifest uses `format: "frogpond-config"` and `version: 1`. Its `workspace` holds app settings and tasks; `addons` holds versioned plugin preferences, plugin data, and connection records under their stable IDs. Compatible unknown plugin payloads are preserved without interpretation. Unsupported manifest versions are rejected, and unsupported local records are retained or block a conflicting replacement.

Package files, browser permission grants, and native helper registration are separate from browser configuration. Install the same compatible packages on the destination browser, reload the extension, then import the manifest. Keep private package sources and the durable package store backed up separately.

## Extend the project

The interface is split into Vue components, reusable composables, and a photo service:

| Location | Responsibility |
| --- | --- |
| `src/App.vue` | Page composition and placement of the clock, lists, photo details, and settings |
| `src/components/` | Individual interface elements |
| `src/composables/useWorkspace.ts` | Versioned settings, list/task actions, and persistence |
| `src/composables/useClock.ts` | Local time, date, and greeting |
| `src/services/photos.ts` | Photo metadata and deterministic daily selection |
| `src/plugins/` | Version-1 SDK, local package loading, lifecycle, scoped storage, and shared connections |
| `examples/` | Separately built pinned links, demo source, and two demo consumers |
| `scripts/addons.mjs` | Durable local package installation, removal, and restore |
| `src/types.ts` | Shared state types |
| `public/manifest.json` | Chrome/Edge extension configuration |

For new optional panels, widgets, or integrations, start with an independent package from the authoring guide. Core features can still use components and composables directly. Placement settings are presets; arbitrary drag-and-drop layout is a future enhancement.

To expand photography, add verified photos and attribution to the catalog. A future live provider can replace the selection service with a fetched daily photo plus a bundled fallback. Keep provider credentials out of shipped browser code; services requiring a secret need a server-side proxy.

Other possible next steps include keyboard shortcuts, recurring tasks, and additional widgets. Keep each feature isolated so the new tab stays fast and quiet.
