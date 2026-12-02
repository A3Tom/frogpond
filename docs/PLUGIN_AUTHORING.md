# Local Frogpond plugins and data sources

For an AI coding agent, use the [plugin agent guide](PLUGIN_AGENT_GUIDE.md). It includes a reusable task prompt, a complete standalone Vue/Vite starter, implementation rules, and a short validation workflow. This guide covers the package format and host behaviour in more detail.

Frogpond loads independently compiled packages from its unpacked extension directory. A **plugin** owns the content of its panel, widget, and optional configuration view. Frogpond owns their outer shell, placement, visibility, and connection selections. A **data source** provides capabilities, such as `items` or a future `pull-requests`. A **connection** is one named configuration of a source. Several plugins can share one connection, and a plugin can select several connections.

These are trusted local packages running in the extension page. The SDK keeps credentials out of normal plugin APIs; it does not isolate hostile code. Source projects and installed packages stay on this machine. Browser data stays in the current profile. No marketplace, server, account sync, remote executable code, or core rebuild is involved in installing a compatible package.

## Try the included examples

Build the framework once, then build and install the separate examples:

```sh
npm run build
npm run examples:build
npm run addons:install -- examples/pinned-links/dist examples/demo-source/dist examples/demo-items/dist examples/demo-summary/dist
```

Reload Frogpond on `chrome://extensions` or `edge://extensions`, then open a new tab. In **Customize**, enable Pinned links and optionally its widget. Its panel supports adding, editing, deleting, and opening named HTTP(S) links. A widget shows the first three links; **All links** opens its panel.

For shared data, create two Demo workspace connections named Engineering and Platform, using those respective team values. Enable Demo items and Demo summary. Select Engineering and Platform for Demo items, and Engineering for Demo summary; enable its widget. The list and summary use the same `items` query with `{}` parameters, so the source read counter for Engineering agrees. Connections with overlapping item IDs remain separate. Refresh, rename a connection, or edit its failure field to `true` to see per-connection behaviour. The title filter in Configure belongs to its plugin and does not change the shared source query.

## Install, update, remove, and restore

`npm run addons:build` builds all ten packages included in this checkout: the four examples, the five repository and pipeline packages, and curated links. It runs their existing builds and leaves output in `examples/<name>/dist`, `addons/repository-activity/dist/<package>`, and `addons/curated-links/dist`. It builds only; install the changed outputs explicitly to update the extension. External private packages keep their own build commands.

```sh
# Install any compiled package, including one outside this repository.
npm run addons:install -- /absolute/path/to/my-private-plugin/dist

# Rebuild only the changed example and reinstall it. Frogpond core is untouched.
npm run examples:build -- pinned-links
npm run addons:install -- examples/pinned-links/dist

# Build all included packages, then reinstall the ones you changed.
npm run addons:build
npm run addons:install -- addons/repository-activity/dist/plugin addons/curated-links/dist

npm run addons:list
npm run addons:remove -- pinned.links
npm run addons:restore
```

Reload the extension after installing, updating, removing, or restoring packages. A package with the same ID replaces the installed version; a content hash changes its installed revision even if its informational version is unchanged. A batch with duplicate IDs is rejected. Invalid metadata, unsupported API versions, missing assets, path escapes, and symlinks are rejected before replacing a working package.

The installer stores durable copies in the gitignored `.frogpond-addons/packages/` directory, then generates `dist/addons/catalog.json` and copies their assets into `dist/addons/<id>/`. Keep your private source project elsewhere if preferred. Do not commit private compiled packages or catalog copies. `npm run build` recreates `dist`, restores the durable packages, then verifies the whole extension; it does not compile add-on sources. Rebuilding a package without reinstalling it leaves the installed copy unchanged. `addons:restore` alone restores an existing core build without compiling it. Do not edit the generated catalog by hand.

Removing or disabling a plugin retains its browser-saved preferences and plugin data, so reinstalling the same compatible ID restores them. Uninstalling Frogpond or clearing its browser data removes that data. Package files and browser data are separate: back up private sources and durable packages yourself.

**Hide plugin** in Customize also disables a plugin and moves it into the collapsed **Hidden plugins** list. **Restore** brings its controls back while leaving it disabled. Host preferences retain an optional API-v1 `hidden` flag (absent means visible); plugins continue to use the same lifecycle and storage APIs. Hiding retains plugin data and connection selections.

**Customize → Configuration** exports and imports a single versioned JSON manifest for the workspace, plugin preferences/data, and connection setup, including data for unavailable packages. Credentials and query caches are excluded. Import replaces the current compatible configuration, preserves connection IDs/bindings, and leaves connections disconnected until setup/reconnect. Plugin payloads remain opaque JSON; plugins must still validate their own schemas when restored. Package code, browser permissions, and native helper registration are not imported. See [configuration backup instructions](USAGE.md#export-and-import-configuration).

The development server uses the empty public catalog. Use the built unpacked extension, or `npm run preview` after building and installing packages, to exercise installed packages.

## Package format

A compiled directory contains `frogpond.json`, an ES-module entry, and any local assets. For example:

```json
{
  "id": "my.links",
  "kind": "plugin",
  "name": "My links",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "index.js",
  "views": {
    "panel": { "sizes": ["regular", "wide"], "positions": ["left", "right"] },
    "widget": { "sizes": ["compact"], "positions": ["left", "right"] },
    "settings": true
  }
}
```

IDs use lowercase letters, numbers, dots, underscores, and hyphens, beginning with a letter or number. Keep the ID stable to retain saved data. Asset path segments use letters, numbers, dots, underscores, and hyphens, without spaces. Optional `styles` is an array of relative CSS file paths; scope every selector to your plugin content. Do not restyle the page or load remote scripts. A plugin declares only views that its factory supplies. A widget-only plugin is supported. `requires` declares source capabilities, for example `[{ "sourceId": "demo.source", "capability": "items" }]`; Frogpond offers compatible connections in Customize.

Optional API-v1 `"defaultConnections": "all"` makes a plugin use all configured connections matching its required source capabilities, including connections added later. Repositories and Pipelines declare this default. Customize provides **Use all compatible connections** and individual connection checkboxes. Host preferences save `connectionMode: "all" | "selected"`; an explicit selection can include no connections. Older nonempty `connectionIds` retain their selection. Older empty bindings adopt the package default without rewriting the stored record. Packages omitting this metadata keep manual selection as their default. Plugins still receive only their effective connections through the existing SDK and never receive credentials.

The authoritative API types are [src/plugins/sdk.ts](../src/plugins/sdk.ts). Type-only imports are erased during compilation. For a private project outside Frogpond, copy those version-1 types into your project and import them locally; there is no published SDK package in this MVP. Use plain JSON snapshots and callbacks across the boundary. Each plugin bundles its own Vue runtime and never receives host Vue refs or components.

Panel positions are `left` and `right`. Widgets also support the optional API-v1 position `clock`: for example, `"widget": { "sizes": ["compact"], "positions": ["clock"] }`. This places the widget below the clock and greeting, following the clock's center or upper placement without moving or resizing the clock. Clock widgets have no host heading or glass card; keep content compact. The host constrains their height and allows scrolling; on short screens, lower page controls move down and the page can scroll while the clock keeps its original anchor. Widgets remain off until the user chooses **Show widget** in Customize. If several positions are declared, **Widget placement → Under clock** selects `clock`; the stored preference keeps the existing `widgetSide` key and accepts this additional value.

## Build your own plugin

Copy `examples/pinned-links` and its small `examples/shared/mount.ts` helper as a starting point, or create a Vite library project with Vue. Change the ID, display name, supported views, and type import paths. Your project needs Vue, Vite, TypeScript, `vue-tsc`, and `@vitejs/plugin-vue`. Precompile `.vue` templates and bundle Vue rather than marking it external. A standalone Vite configuration can be:

```ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2022',
    lib: { entry: 'index.ts', formats: ['es'], fileName: () => 'index.js' },
    rollupOptions: { external: [] },
  },
})
```

Run your type check and Vite build, then copy `frogpond.json` into that output directory. If Vite emits CSS, declare the generated local file in `styles`. No bare module imports, runtime template compiler, `eval`, or `new Function` may remain in shipped code because the extension keeps its local-script CSP. The included [build script](../scripts/build-examples.mjs) uses this arrangement without adding dependencies.

Export `createPlugin(context)`, returning any declared `panel`, `widget`, and `settings` mount functions. A mount receives the allocated content element and a view context. It returns an idempotent disposer that unmounts its private Vue app and releases subscriptions/listeners. The included [mount helper](../examples/shared/mount.ts) forwards Vue errors to the host with `app.config.errorHandler`, and unmounts when the view signal aborts. Host error boundaries do not cover a separate Vue root.

Use `context.storage.read(fallback)`, `write(value)`, and `subscribe(listener)` for one plugin-scoped JSON record. Panel and widget share it, including changes in another tab. Return the unsubscribe callback during disposal. Data is versioned by the host envelope, while the plugin owns its own payload schema and any migration. Retain unsupported payloads and show an explanation instead of silently replacing them. Concurrent writes to the same plugin record use the last completed save; separate plugins cannot overwrite each other's records through this API.

`context.openPanel()` opens the plugin's own panel. Put `data-panel-trigger` on a button that opens it, preserving the host's outside-click handling. Shared classes inside the view are `fp-stack`, `fp-row`, `fp-muted`, `fp-button`, `fp-input`, `fp-list`, `fp-card`, `fp-link`, `fp-error`, and `fp-label`. The host supplies muted text, spacing, borders, inputs, buttons, and existing theme tokens such as `--accent`, `--muted`, and `--line`. Scope custom stylesheet selectors beneath `[data-plugin="my.links"]`, replacing the ID with your own. Keep the photo and central clock visually dominant.

A panel plugin can optionally declare top-level `"icon": "repository"`, `"icon": "links"`, `"icon": "pipelines"`, or `"icon": "search"` to use the corresponding host icon as its launcher. The button retains the package name as its accessible label and tooltip. Omit `icon` for the existing text launcher. Add `"presentation": "drawer"` inside `views.panel` for a sliding glass drawer. Both fields are optional, compatible API-v1 additions. Drawers respect the host's side and size settings, outside-click/Escape closing, focus restoration, narrow screens, and reduced-motion preference. The host owns the icon, animation, and outer glass surface; plugins continue to mount and style only their supplied content element.

Panel views can use the optional API-v1 `view.setPanelActions(actions)` method to place icon buttons beside the host's close button. Each `PanelAction` has a stable `id`, a `label` used for both its accessible name and tooltip, `icon: 'refresh'`, an optional `disabled` boolean, and an `onClick` callback that may return a promise. Pass a new array of plain descriptors whenever availability or loading changes; each call replaces the current actions. The host clears actions when the view closes or fails and ignores late updates and clicks after disposal. Keep recoverable errors inside the view; an unhandled action error is a fatal view failure. Feature-detect this optional method and provide an in-content fallback on older hosts. Widgets and settings views do not receive it. Pass only plain data and callbacks in these descriptors.

Views can register the optional API-v1 `view.setFocusHandler(() => input.focus())` callback once their input exists. The host uses it when a configured shortcut reveals that view, including after an asynchronous mount or when the view is already open. The host clears the callback on disposal and ignores later invocations. Keep the handler inside the supplied element. Host-managed plugin preferences include an optional `hotkey` string, configured in Customize; plugins do not need global keyboard listeners. Shortcuts are local to the Frogpond page, and browser-reserved combinations may not reach it. A panel may declare `"presentation": "dialog"` for a centered search-style surface, in addition to the existing floating panel and `drawer` presentation. Dialogs have an accessible host label but no visible title, close button, or outer glass container; style the search bar and results within the supplied element. The host dims the page while the dialog is open, or while its always-visible widget has focus. Escape or clicking the dimmed page dismisses search. Dialog widgets also omit the host title and Open button. Settings retain the standard panel shell.

Hotbar selection, ordering, and shortcuts belong to the host. **Customize → Plugin hotbar** lists enabled panel plugins; hiding an icon there keeps the plugin and its widgets enabled. Optional API-v1 host preferences `showInHotbar` (omitted means true) and `hotbarPosition` (a nonnegative integer; omitted follows catalog order after explicitly ordered items) retain these choices. An omitted `hotkey` uses the visible item's position in `1`–`9`, then `0`; `hotkey: ''` disables its shortcut. Custom shortcuts stay with the plugin, work off the hotbar, and take priority over automatic numbers. Plain-key shortcuts are ignored in editable controls. Existing preferences need no migration, and package metadata and mount contracts are unchanged.

## Share searchable items

Search is an optional API-v1 addition. A provider declares top-level `"searchable": true` and returns a matching `search(request)` function from `createPlugin`. It still needs a panel or widget. The host discovers enabled, visible providers and activates them on demand even if their panel has never been opened. Older packages that omit `searchable` remain ordinary plugins. The factory and metadata must agree about whether a search function exists.

A provider returns `SearchItem[]`, or `{ items: SearchItem[], error?: string }` when some connections fail while others still have usable results. Each item has a stable provider-local `id`, a `title`, optional `description`, optional `keywords: string[]`, and an optional HTTP(S) `url`. For example, a saved link can return `{ id: link.id, title: link.name || link.url, url: link.url }`. A repository provider should include its connection ID in the item ID because repository identities can overlap across connections. Omit `url` for items whose useful destination is their provider's panel. Never put configuration or credentials in searchable data or errors.

The request supplies `signal` and optional `refresh`. Validate your own storage or adapter payloads, use only this provider's selected `context.connections` and existing `context.query`, and honour cancellation. Reuse the broker's normal cache; do not build a second persistent shared index or poll. `refresh` should be forwarded to broker queries, together with a previously seen `fetchedAt` when available. Retain stale data only for a still-selected, connected connection at the same revision. Use the response's `error` to explain recoverable failures without discarding other connections' usable items.

The optional `request.onUpdate(response)` callback accepts the same array or `{ items, error? }` response as the final return. Feature-detect it with `request.onUpdate?.(response)` on older hosts. Publish complete snapshots to expose broker-cached items or connections that finish first while other work is pending; each replaces this provider's previous snapshot. Continue returning the final response. The host validates and detaches every snapshot. An invalid intermediate update ends only that provider's request with an error, without throwing through its callback. Updates after the request completes, is cancelled, or its provider is disabled are ignored.

The host validates and detaches returned snapshots. Item IDs must be unique within one provider response and at most 16,384 characters, allowing connection-qualified local repository paths. Titles and individual keywords are at most 4,096 characters; descriptions are at most 8,192 characters. Each item accepts up to 100 keywords, and a response accepts up to 10,000 items. URLs are at most 4,096 characters and must use HTTP(S) without embedded usernames or passwords. Invalid responses become an error for that provider, leaving other providers usable. Consumers receive only the documented item fields.

A search consumer feature-detects `context.search`. `list()` returns safe `{ id, name }` provider descriptions. Save the user's chosen provider IDs in the consumer's own versioned storage, then call `query(providerIds, { signal, refresh?, onUpdate? })`. Only those IDs are read; the host returns one `{ providerId, items, error? }` result per distinct requested ID. `onUpdate(result)` receives intermediate snapshots and each provider's final result immediately, allowing fast sources to appear while slow ones continue loading. Replace the previous snapshot for that `providerId`; the promise still returns the final array in requested-provider order. Callback snapshots are detached from provider data and from the final array, and consumer callback exceptions do not interrupt other deliveries. Disabled, hidden, or unavailable providers return an error and no items. One provider's ordinary failure does not fail the whole query. Cancelling the consumer rejects the query and stops updates. Disabling a provider cancels its in-flight contribution and delivers its final error even if the package ignores its signal.

Use `context.search.subscribe(listener)` to react to provider enablement, plugin-owned storage changes, connection changes, and configuration imports. Re-read only the selected providers, cancel superseded work, and return the disposer with the view's other subscriptions. An unavailable stored provider selection should remain saved for reinstalling or re-enabling that package. `context.search.open(providerId)` opens an enabled searchable provider's panel when an item has no URL. Provider content remains owned by its package: consumers do not read other plugins' private storage keys or adapter credentials.

## Add a data source

Start with [demo-source](../examples/demo-source). Source metadata uses `kind: "data-source"`, a nonempty `capabilities` array, and `fields` containing text, URL, or secret setup fields. Each field has `key`, `label`, `type`, optional `required`, and optional non-secret `default`. Secret fields have no default. The host renders these fields and stores each connection independently with a stable ID and revision. Multiple connections to this source are supported.

Export `createSource()`, returning `connect`, `query`, and an optional `disconnect` hook. Setup and queries receive that connection's non-secret config, separate credentials, and an abort signal. `connect` validates setup and optionally returns `{ credentials }`; `query` also receives `connectionId`, capability, and JSON parameters and returns JSON data. Throw an error with a useful message for an expected failure. Never put credentials in result objects, error messages, cache keys, or plugin data. The demo requires no authentication; selecting a real provider's authentication and storage model is later work. Local secret storage is not encrypted vault storage.

Plugin views use `context.connections.list()` and `subscribe()` for selected safe connection IDs, labels, and statuses, then call `context.query(connectionId, capability, params, { signal: view.signal })`. They do not receive raw config or credentials. Include connection identity when grouping results: source item IDs may overlap across connections. The [demo view](../examples/shared/DemoView.vue) shows selection changes, independent failures, stale responses, manual refresh, and a per-plugin title filter.

## Requests, cancellation, and refresh

Reads happen when a view opens or its widget appears, plus explicit Refresh. There is no background polling. The host shares a 60-second result cache and coordinates equivalent reads with Web Locks, including across new tabs. Cache identity includes installed source content revision, connection ID/revision, capability, and canonical JSON parameters. Sorted object keys match; array order remains meaningful. If storage or Web Locks is unavailable, data features report the limitation rather than pretending to share requests.

Pass `onStale` to receive expired cached data while a read is pending. A failure can retain that stale result alongside an error. For Refresh, pass `refresh: true` and the previously delivered `fetchedAt` as `seenAt`; concurrent refresh consumers reuse a newer equivalent result rather than making redundant reads. Different parameters or connections remain independent.

Each view has an abort signal, and each plugin activation has one. Stop subscriptions, deliveries, and new work when they abort. Consumer cancellation does not cancel a read needed by another consumer: an already-started shared read may finish and cache, bounded by a separate 10-second source signal. Sources must honour that signal. Configuration/auth changes and Disconnect increment the connection revision; the host rejects late reads and late connection setup from an older revision. Disconnect clears credentials and private cached responses. Delete removes the saved connection, credentials, cache, and compatible plugin bindings, and cancels old work even if the source is unavailable. Delete is local; it does not invoke provider cleanup or revoke remote tokens. Renaming keeps the ID and existing bindings.

The [repository activity add-on](../addons/repository-activity/README.md) supplies separate GitHub, local repository, and Azure DevOps adapters. The extension grants host access only to `https://api.github.com/*` and `https://dev.azure.com/*`, and declares `nativeMessaging` for its on-demand local helper. The helper also requires browser-specific native-host registration, with the unpacked extension's exact ID. No helper or API query runs merely because these permissions are present. The reusable `azure.devops` and `github.repositories` sources expose both `repository-activity` and `pipelines`, preserving named connections for the separate `pipeline.activity` drawer. Pipeline queries use `{ "kind": "catalog" }` for discovery and `{ "kind": "run", "scope": "...", "pipelineId": "...", "runId": "..." }` for on-demand stage/job/step progress; the versioned JSON contract is in [shared/pipelines.ts](../addons/repository-activity/shared/pipelines.ts). No log endpoints are used. Actions/Build read permissions are needed in addition to any repository permissions; see [pipeline setup](../addons/repository-activity/README.md#pipelines-setup). The [curated links add-on](../addons/curated-links/README.md) can request optional `history` and `favicon` permissions through **Use browser page details** to read visited page titles and cached icons locally. Additional API hosts or browser APIs still need a deliberate manifest change and extension reload; package metadata cannot grant permissions. Pinned links and the deterministic demo source do not use these permissions.
